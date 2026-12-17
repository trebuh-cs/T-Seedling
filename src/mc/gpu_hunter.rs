use std::sync::OnceLock;

use bytemuck::{Pod, Zeroable};
use serde::Serialize;

use crate::mc::rng::skip_760_lut_gpu_words;

const MAX_LAYOUTS_PER_DISPATCH: usize = 512;
const MAX_OUTPUT_HITS: usize = 65_536;

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuLayoutInput {
    pub struct_seed_lo: u32,
    pub struct_seed_hi16: u32,
    pub portal_bx: i32,
    pub portal_bz: i32,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
struct GpuParams {
    layout_count: u32,
    min_eyes: u32,
    salt_lo: u32,
    salt_hi: u32,
    max_outputs: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuHitOutput {
    pub layout_idx: u32,
    pub hi16: u32,
    pub eye_count: u32,
    pub eye_mask: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct GpuInfo {
    pub available: bool,
    pub name: String,
    pub backend: String,
    pub device_type: String,
}

pub struct GpuPortalEngine {
    pub info: GpuInfo,
    device: wgpu::Device,
    queue: wgpu::Queue,
    pipeline: wgpu::ComputePipeline,
    bind_group: wgpu::BindGroup,
    params_buf: wgpu::Buffer,
    layouts_buf: wgpu::Buffer,
    output_buf: wgpu::Buffer,
    staging_buf: wgpu::Buffer,
}

impl GpuPortalEngine {
    pub fn try_init() -> Result<Self, String> {
        pollster::block_on(Self::try_init_async())
    }

    async fn try_init_async() -> Result<Self, String> {
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::PRIMARY,
            ..Default::default()
        });

        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: None,
                force_fallback_adapter: false,
            })
            .await
            .ok_or_else(|| "No high-performance GPU adapter found".to_string())?;

        let ainfo = adapter.get_info();
        let info = GpuInfo {
            available: true,
            name: ainfo.name.clone(),
            backend: format!("{:?}", ainfo.backend),
            device_type: format!("{:?}", ainfo.device_type),
        };

        let (device, queue) = adapter
            .request_device(
                &wgpu::DeviceDescriptor {
                    label: Some("T-Seedling Portal GPU"),
                    required_features: wgpu::Features::empty(),
                    required_limits: wgpu::Limits::default(),
                    memory_hints: wgpu::MemoryHints::Performance,
                },
                None,
            )
            .await
            .map_err(|e| format!("Failed to request GPU device: {e}"))?;

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("portal_eyes.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/portal_eyes.wgsl").into()),
        });

        let lut_words = skip_760_lut_gpu_words();
        let lut_bytes: &[u8] = bytemuck::cast_slice(&lut_words);
        let lut_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("skip_760_lut"),
            size: lut_bytes.len() as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        queue.write_buffer(&lut_buf, 0, lut_bytes);

        let params_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("params"),
            size: std::mem::size_of::<GpuParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let layouts_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("layouts"),
            size: (MAX_LAYOUTS_PER_DISPATCH * std::mem::size_of::<GpuLayoutInput>()) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        // Header (16 bytes: atomic count + 3 pads) + MAX_OUTPUT_HITS * 16 bytes
        let output_byte_size = (16 + MAX_OUTPUT_HITS * std::mem::size_of::<GpuHitOutput>()) as u64;
        let output_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("output_hits"),
            size: output_byte_size,
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::COPY_SRC
                | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let staging_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("staging_hits"),
            size: output_byte_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("portal_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("portal_bg"),
            layout: &bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: lut_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: layouts_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: output_buf.as_entire_binding(),
                },
            ],
        });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("portal_pl"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("portal_pipeline"),
            layout: Some(&pipeline_layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        Ok(Self {
            info,
            device,
            queue,
            pipeline,
            bind_group,
            params_buf,
            layouts_buf,
            output_buf,
            staging_buf,
        })
    }

    /// Evaluates ALL 65,536 upper-16-bit world seeds for each input 48-bit layout on the GPU!
    /// Total world seeds evaluated per call = `layouts.len() * 65_536`.
    pub fn evaluate_layouts(
        &self,
        layouts: &[GpuLayoutInput],
        min_eyes: u8,
        salt: u64,
    ) -> Vec<GpuHitOutput> {
        if layouts.is_empty() {
            return Vec::new();
        }
        let n = layouts.len().min(MAX_LAYOUTS_PER_DISPATCH);

        let params = GpuParams {
            layout_count: n as u32,
            min_eyes: min_eyes as u32,
            salt_lo: salt as u32,
            salt_hi: (salt >> 32) as u32,
            max_outputs: MAX_OUTPUT_HITS as u32,
            _pad0: 0,
            _pad1: 0,
            _pad2: 0,
        };

        self.queue
            .write_buffer(&self.params_buf, 0, bytemuck::bytes_of(&params));
        self.queue
            .write_buffer(&self.layouts_buf, 0, bytemuck::cast_slice(&layouts[..n]));
        // Reset atomic hit counter (first 16 bytes) to 0
        self.queue.write_buffer(&self.output_buf, 0, &[0u8; 16]);

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("portal_dispatch"),
            });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("portal_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            // 256 workgroups * 256 threads = 65,536 hi16 seeds along X, n layouts along Y
            pass.dispatch_workgroups(256, n as u32, 1);
        }

        encoder.copy_buffer_to_buffer(&self.output_buf, 0, &self.staging_buf, 0, 16);
        self.queue.submit(Some(encoder.finish()));

        // Read back just the 4-byte hit count first so zero-hit batches transfer almost nothing!
        let count_slice = self.staging_buf.slice(0..16);
        let (tx, rx) = std::sync::mpsc::channel();
        count_slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        self.device.poll(wgpu::Maintain::Wait);
        if rx.recv().ok().and_then(Result::ok).is_none() {
            return Vec::new();
        }
        let hit_count = {
            let data = count_slice.get_mapped_range();
            u32::from_le_bytes([data[0], data[1], data[2], data[3]])
        };
        self.staging_buf.unmap();

        let clamped = (hit_count as usize).min(MAX_OUTPUT_HITS);
        if clamped == 0 {
            return Vec::new();
        }

        // Copy only the actual hits to staging buffer
        let hits_bytes = (clamped * std::mem::size_of::<GpuHitOutput>()) as u64;
        let mut encoder2 = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("portal_readback"),
            });
        encoder2.copy_buffer_to_buffer(&self.output_buf, 16, &self.staging_buf, 16, hits_bytes);
        self.queue.submit(Some(encoder2.finish()));

        let hits_slice = self.staging_buf.slice(16..(16 + hits_bytes));
        let (tx2, rx2) = std::sync::mpsc::channel();
        hits_slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx2.send(res);
        });
        self.device.poll(wgpu::Maintain::Wait);
        if rx2.recv().ok().and_then(Result::ok).is_none() {
            return Vec::new();
        }
        let result: Vec<GpuHitOutput> = {
            let data = hits_slice.get_mapped_range();
            bytemuck::cast_slice(&data).to_vec()
        };
        self.staging_buf.unmap();

        result
    }
}

/// Global lazy-initialized GPU engine (protected by a mutex for serialized dispatches).
pub fn global_gpu_engine() -> Option<&'static parking_lot::Mutex<GpuPortalEngine>> {
    static ENGINE: OnceLock<Option<parking_lot::Mutex<GpuPortalEngine>>> = OnceLock::new();
    ENGINE
        .get_or_init(|| GpuPortalEngine::try_init().ok().map(parking_lot::Mutex::new))
        .as_ref()
}

pub fn gpu_info() -> GpuInfo {
    match global_gpu_engine() {
        Some(m) => m.lock().info.clone(),
        None => GpuInfo {
            available: false,
            name: "Unavailable (CPU fallback active)".to_string(),
            backend: "CPU".to_string(),
            device_type: "Cpu".to_string(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_gpu_shader_matches_verified_12_eye_seeds() {
        let Some(engine_mtx) = global_gpu_engine() else {
            println!("No GPU adapter available in test environment; skipping GPU shader test.");
            return;
        };
        let engine = engine_mtx.lock();
        println!("Testing GPU shader on: {} ({})", engine.info.name, engine.info.backend);

        // Both verified 12-eye seeds:
        // 2040984539113960933 -> chunk (85, 88)
        // 2598577000427963780 -> chunk (39, 85)
        let seeds: [(u64, i32, i32); 2] = [
            (2040984539113960933u64, 85, 88),
            (2598577000427963780u64, 39, 85),
        ];
        let layouts: Vec<GpuLayoutInput> = seeds
            .iter()
            .map(|&(s, cx, cz)| GpuLayoutInput {
                struct_seed_lo: s as u32,
                struct_seed_hi16: ((s >> 32) & 0xFFFF) as u32,
                portal_bx: cx << 4,
                portal_bz: cz << 4,
            })
            .collect();

        let hits = engine.evaluate_layouts(&layouts, 12, 40_019);
        assert!(
            hits.len() >= 2,
            "Expected GPU to find both verified 12-eye seeds, found {} hits: {:?}",
            hits.len(),
            hits
        );

        for (idx, &(expected_seed, _, _)) in seeds.iter().enumerate() {
            let expected_hi16 = (expected_seed >> 48) as u32;
            let found = hits
                .iter()
                .any(|h| h.layout_idx as usize == idx && h.hi16 == expected_hi16 && h.eye_count == 12 && h.eye_mask == 0xFFF);
            assert!(
                found,
                "GPU shader missed verified 12-eye seed {expected_seed} (expected hi16={expected_hi16}), hits={hits:?}"
            );
        }
        println!("GPU SHADER VERIFIED BOTH 12-EYE SEEDS BIT-EXACT!");
    }
}
