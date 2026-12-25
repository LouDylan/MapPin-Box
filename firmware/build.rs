mod amap_origin;

fn main() {
    println!("cargo:rerun-if-env-changed=MAPINBOX_AMAP_ORIGIN");
    let origin = std::env::var_os("MAPINBOX_AMAP_ORIGIN").unwrap_or_default();
    let origin = origin.to_str().expect("Invalid MAPINBOX_AMAP_ORIGIN");
    assert!(
        origin.is_empty() || amap_origin::valid_origin(origin),
        "MAPINBOX_AMAP_ORIGIN must be an HTTPS origin without a trailing slash"
    );
    println!("cargo:rustc-env=MAPINBOX_AMAP_ORIGIN={origin}");
    println!("cargo::rustc-check-cfg=cfg(esp32, esp32s3)");
    embuild::espidf::sysenv::output();
}
