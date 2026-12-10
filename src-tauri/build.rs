use std::fs;
use std::path::Path;

/// The renderer is plain static files at the project root. Stage only the app
/// assets into `../dist-web` (what `frontendDist` points at) so the Tauri source,
/// build output and node_modules are never bundled.
const ENTRIES: &[&str] = &["index.html", "css", "js", "vendor", "icon.svg"];

fn copy_dir(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let to = dst.join(&name);
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

fn stage_web() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR");
    let root = Path::new(&manifest).join("..");
    let dst = Path::new(&manifest).join("../dist-web");
    println!("cargo:rerun-if-changed=../index.html");
    println!("cargo:rerun-if-changed=../css");
    println!("cargo:rerun-if-changed=../js");
    println!("cargo:rerun-if-changed=../vendor");
    println!("cargo:rerun-if-changed=../icon.svg");

    if dst.exists() {
        fs::remove_dir_all(&dst).expect("clear dist-web");
    }
    fs::create_dir_all(&dst).expect("create dist-web");
    for name in ENTRIES {
        let src = root.join(name);
        if !src.exists() {
            continue;
        }
        let to = dst.join(name);
        if src.is_dir() {
            copy_dir(&src, &to).expect("copy renderer directory");
        } else {
            fs::copy(&src, &to).expect("copy renderer file");
        }
    }
}

fn main() {
    stage_web();
    tauri_build::build()
}
