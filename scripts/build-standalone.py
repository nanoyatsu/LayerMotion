#!/usr/bin/env python3
"""Build a single offline HTML demo. Requires only Python's standard library."""
from pathlib import Path
import json, base64, re
root=Path(__file__).resolve().parents[1]
demo=root/'demo'
config=json.loads((demo/'model.json').read_text())
assets={n['image']:'data:image/png;base64,'+base64.b64encode((demo/n['image']).read_bytes()).decode() for n in config['nodes'] if 'image' in n}
engine=re.sub(r'(?m)^export ', '', (root/'src/engine.js').read_text())
app=re.sub(r'(?m)^import .*?;\n', '', (demo/'app.js').read_text())
# Namespace remains module-scoped; no global symbols leak other than the demo test accessor.
source='const EMBEDDED_MODEL='+json.dumps(config,separators=(',',':'),ensure_ascii=False)+';\nconst EMBEDDED_ASSETS='+json.dumps(assets,separators=(',',':'))+';\n'+engine+'\n'+app
html=(demo/'index.html').read_text().replace('<link rel="stylesheet" href="style.css">', '<style>\n'+(demo/'style.css').read_text()+'\n</style>').replace('<script type="module" src="app.js"></script>', '<script type="module">\n'+source.replace('</script','<\\/script')+'\n</script>')
dist=root/'dist';dist.mkdir(exist_ok=True);(dist/'LayerMotion.html').write_text(html)
print('Built', dist/'LayerMotion.html', (dist/'LayerMotion.html').stat().st_size, 'bytes')
