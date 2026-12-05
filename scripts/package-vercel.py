"""Package a standalone Next.js source upload for Vercel Drop, without env files."""
from datetime import datetime
import json
from pathlib import Path
import shutil
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
destination = root / ".vercel" / ("upload-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
destination.mkdir(parents=True)
for name in ("src", "public"):
    shutil.copytree(root / "apps/web" / name, destination / name)
for name in ("package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "vercel.json"):
    shutil.copyfile(root / "apps/web" / name, destination / name)
config = json.loads((destination / "tsconfig.json").read_text(encoding="utf-8"))
config["compilerOptions"]["paths"]["@bot/*"] = ["./telegram-bot/*"]
(destination / "tsconfig.json").write_text(json.dumps(config, indent=2), encoding="utf-8")
next_config = destination / "next.config.ts"
next_config.write_text(next_config.read_text(encoding="utf-8").replace('path.resolve(process.cwd(), "../..")', "process.cwd()"), encoding="utf-8")
(destination / "telegram-bot").mkdir()
for name in ("worker.ts", "commands.ts", "database.ts"):
    shutil.copyfile(root / "apps/telegram-bot/src" / name, destination / "telegram-bot" / name)
archive = root / ".vercel/taino-santo.zip"
with ZipFile(archive, "w", ZIP_DEFLATED) as output:
    for file in destination.rglob("*"):
        if file.is_file():
            if file.name.startswith(".env"):
                raise RuntimeError("Environment files must not be included in the source upload")
            output.write(file, file.relative_to(destination))
print(f"Vercel source archive: {archive}")
