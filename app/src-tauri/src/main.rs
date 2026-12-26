#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tanggal::engine::{Engine, Frame, Result, Subject, text};
use tanggal::video::{self, Background};
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, FilePath};

struct App {
    engine: Arc<Mutex<Engine>>,
    cancelled: Arc<AtomicBool>,
}

const PHOTOS: [&str; 7] = ["jpg", "jpeg", "png", "webp", "avif", "bmp", "gif"];
const VIDEOS: [&str; 10] = ["mp4", "mov", "webm", "mkv", "avi", "m4v", "wmv", "mpg", "mpeg", "3gp"];

async fn background<T: Send + 'static>(job: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(text)?
}

fn header<'a>(request: &'a Request, name: &str) -> Result<&'a str> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing {name}."))
}

fn body(request: &Request) -> Result<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data.clone()),
        InvokeBody::Json(_) => Err("Expected raw data.".into()),
    }
}

#[tauri::command]
async fn matte(app: State<'_, App>, request: Request<'_>) -> Result<Response> {
    let width: usize = header(&request, "width")?.parse().map_err(text)?;
    let height: usize = header(&request, "height")?.parse().map_err(text)?;
    let subject = if header(&request, "subject")? == "person" { Subject::Person } else { Subject::Object };
    let data = body(&request)?;
    if width == 0 || height == 0 || data.len() != width * height * 4 {
        return Err("This picture could not be read.".into());
    }
    let engine = app.engine.clone();
    background(move || {
        let frame = Frame { data: &data, width, height, channels: 4 };
        engine.lock().map_err(text)?.still(&frame, subject).map(Response::new)
    })
    .await
}

fn with_size(numbers: &[u32], pixels: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(numbers.len() * 4 + pixels.len());
    for number in numbers {
        bytes.extend(number.to_le_bytes());
    }
    bytes.extend(pixels);
    bytes
}

#[tauri::command]
async fn first_frame(app: AppHandle, file: PathBuf) -> Result<Response> {
    let vendor = vendor(&app)?;
    background(move || {
        let probe = video::probe(&vendor, &file)?;
        let rgba: Vec<u8> = probe.first.chunks_exact(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect();
        Ok(Response::new(with_size(&[probe.width as u32, probe.height as u32], &rgba)))
    })
    .await
}

#[tauri::command]
async fn read(file: PathBuf) -> Result<Response> {
    background(move || std::fs::read(file).map(Response::new).map_err(text)).await
}

#[tauri::command]
async fn write(request: Request<'_>) -> Result<()> {
    let encoded = header(&request, "file")?;
    let name: Vec<u8> = (0..encoded.len())
        .step_by(2)
        .map(|i| encoded.get(i..i + 2).and_then(|pair| u8::from_str_radix(pair, 16).ok()).ok_or("Bad file name."))
        .collect::<std::result::Result<_, _>>()?;
    let file = PathBuf::from(String::from_utf8(name).map_err(text)?);
    let data = body(&request)?;
    background(move || std::fs::write(file, data).map_err(|e| format!("The photo could not be saved. {e}"))).await
}

#[tauri::command]
async fn save_video(
    app: State<'_, App>,
    file: PathBuf,
    output: PathBuf,
    subject: Subject,
    background: Background,
    progress: Channel<InvokeResponseBody>,
) -> Result<bool> {
    let (engine, cancelled) = (app.engine.clone(), app.cancelled.clone());
    cancelled.store(false, Ordering::Relaxed);
    self::background(move || {
        let mut shown: Option<Instant> = None;
        video::convert(&mut *engine.lock().map_err(text)?, &file, &output, subject, &background, &cancelled, |p| {
            if shown.is_some_and(|at| at.elapsed() < Duration::from_millis(500)) && p.done != p.total {
                return;
            }
            shown = Some(Instant::now());
            let left = p.seconds / p.done as f32 * (p.total - p.done) as f32;
            let numbers = [p.done as u32, p.total as u32, left.ceil() as u32, p.width as u32, p.height as u32];
            let _ = progress.send(InvokeResponseBody::Raw(with_size(&numbers, p.rgba)));
        })
    })
    .await
}

#[tauri::command]
fn cancel(app: State<App>) {
    app.cancelled.store(true, Ordering::Relaxed);
}

#[tauri::command]
async fn set_gpu(app: State<'_, App>, on: bool) -> Result<()> {
    app.engine.lock().map_err(text)?.set_gpu(on);
    Ok(())
}

#[tauri::command]
async fn gpu(app: State<'_, App>) -> Result<bool> {
    Ok(app.engine.lock().map_err(text)?.gpu())
}

fn local(path: Option<FilePath>) -> Option<PathBuf> {
    path.and_then(|p| p.into_path().ok())
}

#[tauri::command]
async fn pick_files(app: AppHandle) -> Vec<PathBuf> {
    let all: Vec<&str> = PHOTOS.iter().chain(&VIDEOS).copied().collect();
    let files = app.dialog().file().add_filter("Photos and videos", &all).blocking_pick_files();
    files.unwrap_or_default().into_iter().filter_map(|p| p.into_path().ok()).collect()
}

#[tauri::command]
async fn pick_picture(app: AppHandle) -> Option<PathBuf> {
    local(app.dialog().file().add_filter("Pictures", &["jpg", "jpeg", "png", "webp"]).blocking_pick_file())
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<PathBuf> {
    local(app.dialog().file().blocking_pick_folder())
}

#[tauri::command]
async fn pick_output(app: AppHandle, name: PathBuf) -> Option<PathBuf> {
    let extension = name.extension()?.to_str()?.to_owned();
    let mut dialog = app.dialog().file().add_filter(extension.to_uppercase(), &[&extension]).set_file_name(name.to_str()?);
    if let Ok(downloads) = app.path().download_dir() {
        dialog = dialog.set_directory(downloads);
    }
    let picked = local(dialog.blocking_save_file())?;
    if picked.extension().is_some_and(|e| e.eq_ignore_ascii_case(&extension)) {
        return Some(picked);
    }
    let mut full = picked.into_os_string();
    full.push(format!(".{extension}"));
    Some(full.into())
}

#[tauri::command]
fn free_name(folder: PathBuf, name: PathBuf) -> PathBuf {
    let stem = name.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let extension = name.extension().unwrap_or_default().to_string_lossy().into_owned();
    std::iter::once(folder.join(&name))
        .chain((2..).map(|n| folder.join(format!("{stem} ({n}).{extension}"))))
        .find(|path| !path.exists())
        .unwrap()
}

#[tauri::command]
fn show(file: PathBuf) -> Result<()> {
    tauri_plugin_opener::reveal_item_in_dir(file).map_err(text)
}

fn vendor(app: &AppHandle) -> Result<PathBuf> {
    let bundled = app.path().resource_dir().map_err(text)?.join("vendor");
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("vendor");
    Ok(if bundled.join("isnet.onnx").exists() { bundled } else { source })
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
    let port = std::env::var("TANGGAL_TEST_PORT").ok().and_then(|port| port.parse::<u16>().ok());
    let window = match port {
        Some(port) => window.additional_browser_args(&format!(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
        )),
        None => window,
    };
    window.build().map(|_| ())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let engine = Engine::new(&vendor(app.handle())?)?;
            app.manage(App { engine: Arc::new(Mutex::new(engine)), cancelled: Arc::default() });
            open_window(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            matte, first_frame, read, write, save_video, cancel, set_gpu, gpu, pick_files, pick_picture, pick_folder,
            pick_output, free_name, show
        ])
        .run(tauri::generate_context!())
        .expect("Tanggal could not start");
}
