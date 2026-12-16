//! Kerno server binary.
//!
//! Usage:
//!   kerno-server                         Start the API (default 127.0.0.1:8787)
//!   kerno-server --print-openapi         Print the generated OpenAPI JSON
//!   kerno-server --help | --version
//!
//! Environment:
//!   KERNO_DB_PATH                    SQLite file (default: kerno.db)
//!   KERNO_BIND                       Listen address (default: 127.0.0.1:8787)
//!   KERNO_SCHEDULER_INTERVAL_SECS    Scheduler tick interval (default: 15)
//!   KERNO_SCHEDULER                  Set to `off` to disable background ticks
//!   RUST_LOG                         Tracing filter (default: kerno_server=info)

use std::error::Error;
use std::time::Duration;

use kerno_server::automations::spawn_scheduler;
use kerno_server::{build_app, db, openapi_json, AppState};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

const USAGE: &str = "\
Kerno local server

USAGE:
    kerno-server [OPTIONS]

OPTIONS:
    --print-openapi    Print the generated OpenAPI JSON to stdout and exit
    --version          Print the version and exit
    -h, --help         Show this help

ENVIRONMENT:
    KERNO_DB_PATH                    SQLite database file (default: kerno.db)
    KERNO_BIND                       Listen address (default: 127.0.0.1:8787)
    KERNO_SCHEDULER_INTERVAL_SECS    Scheduler tick interval in seconds (default: 15)
    KERNO_SCHEDULER                  Set to off/false/0 to disable scheduler ticks
    RUST_LOG                         Tracing filter (default: kerno_server=info)
";

#[tokio::main]
async fn main() {
    if let Err(error) = run().await {
        eprintln!("kerno-server: {error}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--help" || arg == "-h") {
        print!("{USAGE}");
        return Ok(());
    }
    if args.iter().any(|arg| arg == "--version") {
        println!("kerno-server {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    if args.iter().any(|arg| arg == "--print-openapi") {
        println!("{}", openapi_json());
        return Ok(());
    }
    if let Some(unknown) = args.iter().find(|arg| arg.starts_with('-')) {
        return Err(format!("unknown option {unknown}; run with --help").into());
    }

    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("kerno_server=info,tower_http=info"));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .init();

    let db_path = std::env::var("KERNO_DB_PATH").unwrap_or_else(|_| "kerno.db".into());
    let bind = std::env::var("KERNO_BIND").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let scheduler_off = std::env::var("KERNO_SCHEDULER")
        .map(|value| matches!(value.to_ascii_lowercase().as_str(), "off" | "false" | "0"))
        .unwrap_or(false);
    let interval_secs: u64 = match std::env::var("KERNO_SCHEDULER_INTERVAL_SECS") {
        Ok(raw) => raw
            .parse()
            .map_err(|_| "KERNO_SCHEDULER_INTERVAL_SECS must be a positive integer")?,
        Err(_) => 15,
    };
    if interval_secs == 0 {
        return Err("KERNO_SCHEDULER_INTERVAL_SECS must be greater than zero".into());
    }

    let pool = db::connect_file(&db_path).await?;
    let scheduler = if scheduler_off {
        None
    } else {
        Some(spawn_scheduler(
            pool.clone(),
            Duration::from_secs(interval_secs),
        ))
    };

    let listener = TcpListener::bind(&bind).await?;
    tracing::info!(address = %listener.local_addr()?, db = %db_path, scheduler_interval_secs = interval_secs, "Kerno server listening");
    let result = axum::serve(listener, build_app(AppState { pool }))
        .with_graceful_shutdown(shutdown_signal())
        .await;

    if let Some(handle) = scheduler {
        handle.abort();
    }
    result?;
    Ok(())
}

async fn shutdown_signal() {
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::error!(%error, "failed to listen for Ctrl+C");
    }
    tracing::info!("shutdown signal received");
}
