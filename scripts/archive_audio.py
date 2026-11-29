"""Create a CI audio ZIP with paths relative to the repository root."""
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
destination = Path(sys.argv[1] if len(sys.argv) > 1 else 'generated/worddrop-audio.zip').resolve()
if not destination.is_relative_to((root / 'generated').resolve()):
    raise ValueError('Save generated archives under generated/.')
destination.parent.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(destination, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
    for path in sorted((root / 'words/audio').rglob('*')):
        if path.is_file() and path.suffix in {'.mp3', '.json'}:
            archive.write(path, path.relative_to(root).as_posix())
print(f'Audio archive created at {destination}')
