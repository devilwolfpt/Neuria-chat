use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=NEURIA_BRIDGE_PACKAGE");
    let out_dir = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR"));
    let package = out_dir.join("bridge-package.zip");
    if let Some(source) =
        env::var_os("NEURIA_BRIDGE_PACKAGE").filter(|path| PathBuf::from(path).is_file())
    {
        fs::copy(source, package).expect("copy bridge package");
    } else {
        // Empty ZIP end record: lets cargo test/build run without a packaged runtime.
        fs::write(
            package,
            [
                0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            ],
        )
        .expect("write placeholder bridge package");
    }
}
