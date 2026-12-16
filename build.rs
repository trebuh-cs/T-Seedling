fn main() {
    let _ = std::fs::create_dir_all("frontend/dist");
    println!("cargo:rerun-if-changed=c_bridge/cubiomes_bridge.c");
    println!("cargo:rerun-if-changed=c_bridge/cubiomes_bridge.h");
    println!("cargo:rerun-if-changed=third_party/cubiomes");

    let mut build = cc::Build::new();
    build
        .include("third_party/cubiomes")
        .include("c_bridge")
        .file("third_party/cubiomes/biomenoise.c")
        .file("third_party/cubiomes/biomes.c")
        .file("third_party/cubiomes/finders.c")
        .file("third_party/cubiomes/generator.c")
        .file("third_party/cubiomes/layers.c")
        .file("third_party/cubiomes/noise.c")
        .file("third_party/cubiomes/quadbase.c")
        .file("third_party/cubiomes/util.c")
        .file("c_bridge/cubiomes_bridge.c")
        .opt_level(3)
        .warnings(false);

    if cfg!(target_env = "msvc") {
        build.flag("/O2");
    } else {
        build.flag("-O3").flag("-ffast-math");
    }

    build.compile("cubiomes_bridge");
}
