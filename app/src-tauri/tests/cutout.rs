use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use tanggal::engine::{Engine, Frame, Subject};
use tanggal::video::{Background, Probe, convert, probe};

fn alpha(rgba: &[u8], width: usize, x: usize, y: usize) -> u8 {
    rgba[(y * width + x) * 4 + 3]
}

#[test]
fn cuts_photos_and_videos() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let vendor = root.join("vendor");
    let photo = root.join("tests/coffee.png");
    let mut engine = Engine::new(&vendor).unwrap();

    let Probe { width, height, first, .. } = probe(&vendor, &photo).unwrap();
    for _ in 0..3 {
        let frame = Frame { data: &first, width, height, channels: 3 };
        let cut = engine.still(&frame, Subject::Object).unwrap();
        assert!(alpha(&cut, width, 10, 10) < 10);
        assert!(alpha(&cut, width, 290, 130) > 245);
    }
    println!("graphics card: {}", engine.gpu());

    let folder = std::env::temp_dir().join("tanggal-test");
    std::fs::create_dir_all(&folder).unwrap();
    let clip = folder.join("clip.mp4");
    let tool: PathBuf = if cfg!(windows) { vendor.join("ffmpeg.exe") } else { "ffmpeg".into() };
    let made = std::process::Command::new(tool)
        .args(["-v", "error", "-y", "-loop", "1", "-i"])
        .arg(&photo)
        .args("-f lavfi -i sine=440 -t 0.5 -r 12 -vf scale=480:320 -pix_fmt yuv420p -c:v libx264 -c:a aac".split(' '))
        .arg(&clip)
        .status()
        .unwrap();
    assert!(made.success());

    let go = AtomicBool::new(false);
    for (name, subject, background) in [
        ("clear.mov", Subject::Object, Background::None),
        ("clear.webm", Subject::Person, Background::None),
        ("color.mp4", Subject::Object, Background::Color { color: "#00B140".into() }),
        ("picture.mp4", Subject::Person, Background::Image { file: photo.clone() }),
        ("blur.mp4", Subject::Object, Background::Blur),
    ] {
        let output = folder.join(name);
        let mut frames = 0;
        assert!(convert(&mut engine, &clip, &output, subject, &background, &go, |p| frames = p.done).unwrap());
        assert_eq!(frames, 6, "{name}");
        assert_eq!(probe(&vendor, &output).unwrap().width, 480, "{name}");
    }
    let green = probe(&vendor, &folder.join("color.mp4")).unwrap().first;
    assert!(green[0] < 40 && green[1] > 150);

    let kept = folder.join("stopped.mp4");
    let stop = AtomicBool::new(true);
    assert!(!convert(&mut engine, &clip, &kept, Subject::Person, &Background::Blur, &stop, |_| {}).unwrap());
    assert!(!kept.exists() && !folder.join("stopped.partial.mp4").exists());
    assert!(convert(&mut engine, &clip, &clip, Subject::Person, &Background::Blur, &go, |_| {}).is_err());
}
