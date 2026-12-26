use ort::environment::Environment;
use ort::ep::DirectML;
use ort::session::Session;
use ort::session::builder::GraphOptimizationLevel;
use ort::value::{DynValue, Tensor, TensorRef};
use rayon::prelude::*;
use std::path::{Path, PathBuf};

const SIZE: usize = 1024;
const PLANE: usize = SIZE * SIZE;

pub type Result<T> = std::result::Result<T, String>;

pub fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Subject {
    Person,
    Object,
}

pub struct Frame<'a> {
    pub data: &'a [u8],
    pub width: usize,
    pub height: usize,
    pub channels: usize,
}

pub struct Memory([DynValue; 4]);

impl Memory {
    pub fn new() -> Result<Self> {
        let zero = || {
            Tensor::from_array(([1usize, 1, 1, 1], vec![0f32]))
                .map(|t| t.into_dyn())
                .map_err(text)
        };
        Ok(Self([zero()?, zero()?, zero()?, zero()?]))
    }
}

pub struct Engine {
    vendor: PathBuf,
    environment: Environment,
    gpu: bool,
    object: Option<Session>,
    person: Option<Session>,
}

impl Engine {
    pub fn new(vendor: &Path) -> Result<Self> {
        let library = if cfg!(windows) { "onnxruntime.dll" } else { "libonnxruntime.so" };
        let library = [vendor.join(library), vendor.with_file_name(library)]
            .into_iter()
            .find(|path| path.exists())
            .ok_or("Part of Tanggal is missing. Install it again.")?;
        let environment = ort::init_from(library).map_err(text)?.with_telemetry(false).build().map_err(text)?;
        Ok(Self { vendor: vendor.to_owned(), environment, gpu: cfg!(windows), object: None, person: None })
    }

    pub fn vendor(&self) -> &Path {
        &self.vendor
    }

    pub fn gpu(&self) -> bool {
        self.gpu
    }

    pub fn set_gpu(&mut self, gpu: bool) {
        if self.gpu != gpu {
            self.gpu = gpu;
            self.object = None;
            self.person = None;
        }
    }

    fn load(&self, name: &str) -> Result<Session> {
        let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
        let mut builder = Session::builder(&self.environment)
            .map_err(text)?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(text)?
            .with_intra_threads((cores / 2).max(2))
            .map_err(text)?
            .with_intra_op_spinning(false)
            .map_err(text)?;
        if self.gpu {
            builder = builder
                .with_memory_pattern(false)
                .map_err(text)?
                .with_execution_providers([DirectML::default().build().error_on_failure()])
                .map_err(text)?;
        }
        builder.commit_from_file(self.vendor.join(name)).map_err(text)
    }

    fn with_fallback<T>(&mut self, mut attempt: impl FnMut(&mut Self) -> Result<T>) -> Result<T> {
        match attempt(self) {
            Err(_) if self.gpu => {
                self.set_gpu(false);
                attempt(self)
            }
            result => result,
        }
    }

    pub fn still(&mut self, frame: &Frame, subject: Subject) -> Result<Vec<u8>> {
        if subject == Subject::Object {
            return self.object(frame);
        }
        let mut memory = Memory::new()?;
        for _ in 0..3 {
            self.person(frame, &mut memory)?;
        }
        self.person(frame, &mut memory)
    }

    pub fn object(&mut self, frame: &Frame) -> Result<Vec<u8>> {
        let rgb = shrink(frame);
        let peak = rgb.par_iter().copied().reduce(|| 1e-6, f32::max);
        let input: Vec<f32> = rgb.par_iter().map(|v| v / peak - 0.5).collect();
        let mut alpha = self.with_fallback(|engine| {
            if engine.object.is_none() {
                engine.object = Some(engine.load("isnet.onnx")?);
            }
            let tensor = TensorRef::from_array_view(([1usize, 3, SIZE, SIZE], &*input)).map_err(text)?;
            let outputs = engine
                .object
                .as_mut()
                .unwrap()
                .run(ort::inputs!["input_image" => tensor])
                .map_err(text)?;
            let (_, alpha) = outputs["output_image"].try_extract_tensor::<f32>().map_err(text)?;
            Ok(alpha.to_vec())
        })?;
        let (low, high) = alpha
            .par_iter()
            .fold(|| (f32::MAX, f32::MIN), |(l, h), v| (l.min(*v), h.max(*v)))
            .reduce(|| (f32::MAX, f32::MIN), |a, b| (a.0.min(b.0), a.1.max(b.1)));
        let span = (high - low).max(1e-6);
        alpha.par_iter_mut().for_each(|v| *v = (*v - low) / span);
        Ok(cut_object(frame, &rgb, &alpha))
    }

    pub fn person(&mut self, frame: &Frame, memory: &mut Memory) -> Result<Vec<u8>> {
        let Frame { data, width, height, channels } = *frame;
        let plane = width * height;
        let mut input = vec![0f32; 3 * plane];
        input.par_chunks_mut(plane).enumerate().for_each(|(c, out)| {
            for (v, pixel) in out.iter_mut().zip(data.chunks_exact(channels)) {
                *v = pixel[c] as f32 / 255.0;
            }
        });
        let ratio = [(512.0 / width.max(height) as f32).min(1.0)];
        self.with_fallback(|engine| {
            if engine.person.is_none() {
                engine.person = Some(engine.load("rvm.onnx")?);
            }
            let source = TensorRef::from_array_view(([1usize, 3, height, width], &*input)).map_err(text)?;
            let downsample = TensorRef::from_array_view(([1usize], &ratio[..])).map_err(text)?;
            let [r1, r2, r3, r4] = &memory.0;
            let mut outputs = engine
                .person
                .as_mut()
                .unwrap()
                .run(ort::inputs![
                    "src" => source, "r1i" => r1, "r2i" => r2, "r3i" => r3, "r4i" => r4,
                    "downsample_ratio" => downsample
                ])
                .map_err(text)?;
            let mut keep = |name| outputs.remove(name).ok_or_else(|| "The video model gave no result.".to_string());
            let next = [keep("r1o")?, keep("r2o")?, keep("r3o")?, keep("r4o")?];
            let (_, alpha) = outputs["pha"].try_extract_tensor::<f32>().map_err(text)?;
            let (_, color) = outputs["fgr"].try_extract_tensor::<f32>().map_err(text)?;
            let mut out = vec![0u8; plane * 4];
            out.par_chunks_exact_mut(4).enumerate().for_each(|(i, pixel)| {
                let a = alpha[i];
                let edge = a > 0.004 && a < 0.996;
                for c in 0..3 {
                    pixel[c] = if edge { (color[i + c * plane] * 255.0 + 0.5) as u8 } else { data[i * channels + c] };
                }
                pixel[3] = (a * 255.0 + 0.5) as u8;
            });
            drop(outputs);
            memory.0 = next;
            Ok(out)
        })
    }
}

fn shrink(frame: &Frame) -> Vec<f32> {
    let Frame { data, width, height, channels } = *frame;
    let span = |i: usize, full: usize| {
        let start = i * full / SIZE;
        start..((i + 1) * full / SIZE).max(start + 1)
    };
    let mut pixels = vec![[0f32; 3]; PLANE];
    pixels.par_chunks_exact_mut(SIZE).enumerate().for_each(|(y, row)| {
        for (x, out) in row.iter_mut().enumerate() {
            let mut sum = [0u32; 3];
            let columns = span(x, width);
            let rows = span(y, height);
            let count = (columns.len() * rows.len()) as f32 * 255.0;
            for sy in rows {
                for sx in columns.clone() {
                    let i = (sy * width + sx) * channels;
                    for c in 0..3 {
                        sum[c] += data[i + c] as u32;
                    }
                }
            }
            *out = sum.map(|v| v as f32 / count);
        }
    });
    let mut planar = vec![0f32; 3 * PLANE];
    planar.par_chunks_exact_mut(PLANE).enumerate().for_each(|(c, out)| {
        for (v, pixel) in out.iter_mut().zip(&pixels) {
            *v = pixel[c];
        }
    });
    planar
}

fn blur_rows(source: &[f32], size: usize, radius: usize) -> Vec<f32> {
    let mut out = vec![0f32; source.len()];
    out.par_chunks_exact_mut(size).zip(source.par_chunks_exact(size)).for_each(|(out, row)| {
        let mut sum: f32 = row[..=radius].iter().sum();
        for x in 0..size {
            out[x] = sum;
            if x + radius + 1 < size {
                sum += row[x + radius + 1];
            }
            if x >= radius {
                sum -= row[x - radius];
            }
        }
    });
    out
}

fn transpose(source: &[f32], size: usize) -> Vec<f32> {
    let mut out = vec![0f32; source.len()];
    out.par_chunks_exact_mut(size).enumerate().for_each(|(y, row)| {
        for (x, v) in row.iter_mut().enumerate() {
            *v = source[x * size + y];
        }
    });
    out
}

fn box_blur(source: &[f32], size: usize, radius: usize) -> Vec<f32> {
    let across = transpose(&blur_rows(source, size, radius), size);
    transpose(&blur_rows(&across, size, radius), size)
}

struct Lookup {
    near: usize,
    far: usize,
    mix: f32,
}

fn lookup(i: usize, full: usize, size: usize) -> Lookup {
    let at = ((i as f32 + 0.5) * size as f32 / full as f32 - 0.5).clamp(0.0, (size - 1) as f32);
    let near = at as usize;
    Lookup { near, far: (near + 1).min(size - 1), mix: at - near as f32 }
}

fn sample(source: &[f32], size: usize, x: &Lookup, y: &Lookup) -> f32 {
    let row = |r: usize| source[r * size + x.near] * (1.0 - x.mix) + source[r * size + x.far] * x.mix;
    row(y.near) * (1.0 - y.mix) + row(y.far) * y.mix
}

fn cut_object(frame: &Frame, rgb: &[f32], alpha: &[f32]) -> Vec<u8> {
    let Frame { data, width, height, channels } = *frame;
    let inverse: Vec<f32> = alpha.iter().map(|a| 1.0 - a).collect();
    let average = |weights: &[f32]| -> Vec<Vec<f32>> {
        let total = box_blur(weights, SIZE, 12);
        rgb.par_chunks_exact(PLANE)
            .map(|channel| {
                let weighted: Vec<f32> = channel.iter().zip(weights).map(|(v, w)| v * w).collect();
                let mut soft = box_blur(&weighted, SIZE, 12);
                for i in 0..PLANE {
                    soft[i] = if total[i] > 1e-3 { soft[i] / total[i] } else { channel[i] };
                }
                soft
            })
            .collect()
    };
    let front = average(alpha);
    let back = average(&inverse);
    let columns: Vec<Lookup> = (0..width).map(|x| lookup(x, width, SIZE)).collect();

    let mut out = vec![0u8; width * height * 4];
    out.par_chunks_exact_mut(width * 4).enumerate().for_each(|(y, row)| {
        let line = lookup(y, height, SIZE);
        for (x, pixel) in row.chunks_exact_mut(4).enumerate() {
            let column = &columns[x];
            let a = sample(alpha, SIZE, column, &line);
            let source = &data[(y * width + x) * channels..];
            let near = line.near * SIZE + column.near;
            for c in 0..3 {
                let v = source[c] as f32;
                pixel[c] = if a <= 0.004 || a >= 0.996 {
                    source[c]
                } else {
                    let f = front[c][near] * 255.0;
                    let b = back[c][near] * 255.0;
                    (f + a * (v - a * f - (1.0 - a) * b)) as u8
                };
            }
            pixel[3] = (a * 255.0 + 0.5) as u8;
        }
    });
    out
}

pub fn blur_behind(rgba: &mut [u8], frame: &Frame) {
    const SMALL: usize = 96;
    let Frame { data, width, height, channels } = *frame;
    let mut sums = vec![vec![0f32; SMALL * SMALL]; 4];
    for y in (0..height).step_by((height / SMALL / 4).max(1)) {
        for x in (0..width).step_by((width / SMALL / 4).max(1)) {
            let i = y * width + x;
            let cell = y * SMALL / height * SMALL + x * SMALL / width;
            let weight = 255.01 - rgba[i * 4 + 3] as f32;
            for c in 0..3 {
                sums[c][cell] += data[i * channels + c] as f32 * weight;
            }
            sums[3][cell] += weight;
        }
    }
    let soft: Vec<Vec<f32>> = sums.iter().map(|s| box_blur(&box_blur(s, SMALL, 3), SMALL, 3)).collect();
    let colors: Vec<Vec<f32>> = (0..3).map(|c| soft[c].iter().zip(&soft[3]).map(|(v, w)| v / w).collect()).collect();
    let columns: Vec<Lookup> = (0..width).map(|x| lookup(x, width, SMALL)).collect();
    rgba.par_chunks_exact_mut(width * 4).enumerate().for_each(|(y, row)| {
        let line = lookup(y, height, SMALL);
        for (pixel, column) in row.chunks_exact_mut(4).zip(&columns) {
            if pixel[3] == 255 {
                continue;
            }
            let a = pixel[3] as f32 / 255.0;
            for c in 0..3 {
                pixel[c] = (pixel[c] as f32 * a + sample(&colors[c], SMALL, column, &line) * (1.0 - a)) as u8;
            }
            pixel[3] = 255;
        }
    });
}
