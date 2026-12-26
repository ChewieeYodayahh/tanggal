use crate::engine::{Engine, Frame, Memory, Result, Subject, blur_behind, text};
use std::ffi::OsStr;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{self, JoinHandle};
use std::time::Instant;

const EVEN: &str = "scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1";

#[derive(serde::Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Background {
    None,
    Color { color: String },
    Image { file: PathBuf },
    Blur,
}

pub struct Probe {
    pub width: usize,
    pub height: usize,
    pub fps: String,
    pub frames: usize,
    pub first: Vec<u8>,
}

pub struct Progress<'a> {
    pub done: usize,
    pub total: usize,
    pub seconds: f32,
    pub width: usize,
    pub height: usize,
    pub rgba: &'a [u8],
}

struct Tool {
    child: Child,
    log: Option<JoinHandle<String>>,
}

impl Tool {
    fn start<S: AsRef<OsStr>>(vendor: &Path, args: &[S], input: Stdio, output: Stdio) -> Result<Self> {
        let program = if cfg!(windows) { vendor.join("ffmpeg.exe") } else { "ffmpeg".into() };
        let mut command = Command::new(program);
        command.args(["-hide_banner", "-nostdin", "-y"]).args(args).stdin(input).stdout(output).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const NO_WINDOW: u32 = 0x0800_0000;
            const BELOW_NORMAL: u32 = 0x0000_4000;
            command.creation_flags(NO_WINDOW | BELOW_NORMAL);
        }
        let mut child = command.spawn().map_err(|e| format!("The video tool could not start. {e}"))?;
        let mut errors = child.stderr.take().unwrap();
        let log = thread::spawn(move || {
            let mut bytes = Vec::new();
            let _ = errors.read_to_end(&mut bytes);
            String::from_utf8_lossy(&bytes).into_owned()
        });
        Ok(Self { child, log: Some(log) })
    }

    fn finish(&mut self) -> (bool, String) {
        drop(self.child.stdin.take());
        let ok = self.child.wait().is_ok_and(|status| status.success());
        (ok, self.log.take().map(|log| log.join().unwrap_or_default()).unwrap_or_default())
    }
}

impl Drop for Tool {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn number_before(line: &str, unit: &str) -> Option<f64> {
    line[..line.find(unit)?].rsplit([' ', ',']).next()?.parse().ok()
}

fn frame_rate(log: &str) -> (String, f64) {
    let line = log.lines().find(|line| line.contains("Video:")).unwrap_or_default();
    let rate = number_before(line, " fps").or_else(|| number_before(line, " tbr")).unwrap_or(30.0);
    for base in [24, 30, 60, 120] {
        let exact = f64::from(base) * 1000.0 / 1001.0;
        if (rate - exact).abs() < 0.006 {
            return (format!("{}/1001", base * 1000), exact);
        }
    }
    (rate.to_string(), rate)
}

fn duration(log: &str) -> Option<f64> {
    let time = log.split("Duration: ").nth(1)?.split(',').next()?;
    let mut parts = time.split(':').map(|p| p.trim().parse::<f64>());
    Some(parts.next()?.ok()? * 3600.0 + parts.next()?.ok()? * 60.0 + parts.next()?.ok()?)
}

pub fn probe(vendor: &Path, file: &Path) -> Result<Probe> {
    let args = ["-i".as_ref(), file.as_os_str(), "-frames:v".as_ref(), "1".as_ref(), "-vf".as_ref(), EVEN.as_ref(),
        "-c:v".as_ref(), "ppm".as_ref(), "-f".as_ref(), "image2pipe".as_ref(), "pipe:1".as_ref()];
    let mut tool = Tool::start(vendor, &args, Stdio::null(), Stdio::piped())?;
    let mut ppm = Vec::new();
    tool.child.stdout.take().unwrap().read_to_end(&mut ppm).map_err(text)?;
    let (_, log) = tool.finish();
    read_ppm(&ppm)
        .map(|(width, height, first)| {
            let (fps, rate) = frame_rate(&log);
            let frames = (duration(&log).unwrap_or(0.0) * rate).round().max(1.0) as usize;
            Probe { width, height, fps, frames, first }
        })
        .ok_or_else(|| "This video could not be opened. Try an MP4, MOV, WebM, MKV or AVI file.".into())
}

fn read_ppm(ppm: &[u8]) -> Option<(usize, usize, Vec<u8>)> {
    let mut start = 0;
    let mut fields = [""; 4];
    for field in &mut fields {
        let end = start + ppm.get(start..)?.iter().position(|b| b.is_ascii_whitespace())?;
        *field = std::str::from_utf8(&ppm[start..end]).ok()?;
        start = end + 1;
    }
    let (width, height) = (fields[1].parse().ok()?, fields[2].parse().ok()?);
    (fields[0] == "P6").then_some((width, height, ppm.get(start..start + width * height * 3)?.to_vec()))
}

fn encode_args(output: &Path, file: &Path, probe: &Probe, background: &Background) -> Result<Vec<std::ffi::OsString>> {
    let (w, h, fps) = (probe.width, probe.height, &probe.fps);
    let mut args: Vec<std::ffi::OsString> = Vec::new();
    let mut add = |line: &str| args.extend(line.split(' ').map(Into::into));
    add(&format!("-f rawvideo -pix_fmt rgba -s {w}x{h} -r {fps} -i pipe:0 -i"));
    args.push(file.into());
    let mut add = |line: &str| args.extend(line.split(' ').map(Into::into));
    if let Background::None = background {
        add("-map 0:v -map 1:a?");
        add(if output.extension().is_some_and(|e| e.eq_ignore_ascii_case("webm")) {
            "-c:v libvpx-vp9 -pix_fmt yuva420p -crf 24 -b:v 0 -deadline realtime -cpu-used 5 -row-mt 1 -auto-alt-ref 0 -c:a libopus"
        } else {
            "-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -vendor apl0 -c:a aac"
        });
    } else {
        let back = match background {
            Background::Image { file } => {
                add(&format!("-loop 1 -r {fps} -i"));
                args.push(file.into());
                format!("[2:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1")
            }
            Background::Color { color } => {
                let hex = color.trim_start_matches('#');
                if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err("That color is not valid.".into());
                }
                format!("color=0x{hex}:s={w}x{h}:r={fps}")
            }
            _ => format!("color=black:s={w}x{h}:r={fps}"),
        };
        args.push("-filter_complex".into());
        args.push(format!("{back}[bg];[bg][0:v]overlay=shortest=1:format=auto,format=yuv420p[v]").into());
        args.extend("-map [v] -map 1:a? -c:v libx264 -crf 18 -preset veryfast -c:a aac -movflags +faststart".split(' ').map(Into::into));
    }
    args.push(output.into());
    Ok(args)
}

fn same_file(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(a), Ok(b)) if a == b)
}

pub fn convert(
    engine: &mut Engine,
    file: &Path,
    output: &Path,
    subject: Subject,
    background: &Background,
    cancelled: &AtomicBool,
    mut on_progress: impl FnMut(Progress),
) -> Result<bool> {
    let protected = matches!(background, Background::Image { file } if same_file(file, output));
    if protected || same_file(file, output) {
        return Err("Choose a different name so the original file is kept.".into());
    }
    let vendor = engine.vendor().to_owned();
    let probe = probe(&vendor, file)?;
    let (width, height) = (probe.width, probe.height);
    let extension = output.extension().unwrap_or_default().to_string_lossy();
    let partial = output.with_extension(format!("partial.{extension}"));

    let filter = format!("fps={},{EVEN}", probe.fps);
    let read_args = ["-i".as_ref(), file.as_os_str(), "-map".as_ref(), "0:v:0".as_ref(), "-vf".as_ref(), filter.as_ref(),
        "-pix_fmt".as_ref(), "rgb24".as_ref(), "-f".as_ref(), "rawvideo".as_ref(), "pipe:1".as_ref()];
    let mut reader = Tool::start(&vendor, &read_args, Stdio::null(), Stdio::piped())?;
    let write_args = encode_args(&partial, file, &probe, background)?;
    let mut writer = Tool::start(&vendor, &write_args, Stdio::piped(), Stdio::null())?;

    let mut work = || -> Result<bool> {
        let mut source = reader.child.stdout.take().unwrap();
        let mut data = vec![0u8; width * height * 3];
        let mut memory = Memory::new()?;
        let started = Instant::now();
        let mut done = 0;
        loop {
            match source.read_exact(&mut data) {
                Err(e) if e.kind() == ErrorKind::UnexpectedEof => break,
                other => other.map_err(text)?,
            }
            if cancelled.load(Ordering::Relaxed) {
                return Ok(false);
            }
            let frame = Frame { data: &data, width, height, channels: 3 };
            let mut rgba = match subject {
                Subject::Person => engine.person(&frame, &mut memory)?,
                Subject::Object => engine.object(&frame)?,
            };
            if let Background::Blur = background {
                blur_behind(&mut rgba, &frame);
            }
            if writer.child.stdin.as_mut().unwrap().write_all(&rgba).is_err() {
                break;
            }
            done += 1;
            on_progress(Progress {
                done,
                total: probe.frames.max(done),
                seconds: started.elapsed().as_secs_f32(),
                width,
                height,
                rgba: &rgba,
            });
        }
        let (ok, log) = writer.finish();
        if !ok || done == 0 {
            return Err(format!("The video could not be saved. {}", log.lines().last().unwrap_or_default()));
        }
        std::fs::rename(&partial, output).map_err(|e| format!("The video could not be saved. {e}"))?;
        Ok(true)
    };
    let result = work();
    if !matches!(result, Ok(true)) {
        drop(writer);
        let _ = std::fs::remove_file(&partial);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_rates_and_lengths() {
        let log = "  Duration: 00:01:02.50, start: 0\n  Stream #0:0: Video: h264, yuv420p, 1920x1080, 29.97 fps, 29.97 tbr";
        assert_eq!(frame_rate(log).0, "30000/1001");
        assert_eq!(frame_rate("Video: h264, 25 fps").0, "25");
        assert_eq!(duration(log), Some(62.5));
    }
}
