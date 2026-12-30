#!/usr/bin/env python3
"""Regenerate original demo PNGs from authored vector sources (Inkscape)."""
from pathlib import Path
import subprocess
ROOT=Path(__file__).resolve().parents[1]
for svg in sorted((ROOT/'demo/art').glob('*.svg')):
    out=ROOT/'demo/assets'/f'{svg.stem}.png'
    subprocess.run(['inkscape', str(svg), '--export-type=png',f'--export-filename={out}','--export-dpi=144'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
