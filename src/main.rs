mod cli;
mod mc;
mod server;

use clap::Parser;
use cli::{Cli, Commands};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = Cli::parse();

    match args.command {
        None => {
            server::run_server("127.0.0.1", 3847, true).await?;
        }
        Some(Commands::Serve {
            host,
            port,
            no_open,
        }) => {
            server::run_server(&host, port, !no_open).await?;
        }
        Some(Commands::Inspect {
            seed,
            mc,
            top,
            json,
        }) => {
            cli::run_inspect(&seed, &mc, top, json);
        }
        Some(Commands::Scan {
            start,
            count,
            min_eyes,
            mode,
            mc,
            only_exact,
            json,
        }) => {
            cli::run_scan_cli(start, count, min_eyes, mode, &mc, only_exact, json);
        }
    }

    Ok(())
}
