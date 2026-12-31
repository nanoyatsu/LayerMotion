#!/usr/bin/env python3
"""Offline desktop/mobile Chromium acceptance test for the actual packaged HTML."""
from pathlib import Path
import json, math, os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'test-output';OUT.mkdir(exist_ok=True)
URL=(ROOT/'dist/LayerMotion.html').as_uri()
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1240,'height':980},device_scale_factor=1,accept_downloads=True)
    errors=[];failed=[];external=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('requestfailed',lambda r:failed.append(r.url))
    page.on('request',lambda r: external.append(r.url) if r.url.startswith(('http:','https:')) else None)
    page.goto(URL);page.wait_for_function('window.demo?.runtime?.drawables?.length >= 15',timeout=12000)
    layers=page.evaluate('window.demo.runtime.drawables.length');print('layers',layers)
    assert page.locator('#status').inner_text().startswith(str(layers))
    # Read pixels immediately after drawing. A visible model must have substantial opaque coverage.
    pixels=page.evaluate('''()=>{const r=demo.runtime,g=r.gl;r.render();let p;if(g){p=new Uint8Array(r.canvas.width*r.canvas.height*4);g.readPixels(0,0,r.canvas.width,r.canvas.height,g.RGBA,g.UNSIGNED_BYTE,p);}else{p=r.ctx.getImageData(0,0,r.canvas.width,r.canvas.height).data;}let opaque=0;for(let i=3;i<p.length;i+=4)if(p[i]>20)opaque++;return [opaque,p.length/4,g?g.getError():0] }''')
    assert pixels[0]>pixels[1]*.12 and pixels[2]==0,pixels
    print('opaque coverage %.2f%%'%(100*pixels[0]/pixels[1]))
    page.locator('#canvas').scroll_into_view_if_needed();page.wait_for_timeout(180)
    page.screenshot(path=str(OUT/'desktop.png'),full_page=True)
    canvas=page.locator('#canvas'); box=canvas.bounding_box(); assert box
    # Transform model position to browser coordinates robust to stage resizing.
    def csspoint(x,y):
        return page.evaluate('''([x,y])=>{const r=demo.runtime,b=r.canvas.getBoundingClientRect(),v=r.viewport();return {x:b.left+(v.x+x/r.model.width*v.width)*b.width/r.canvas.width,y:b.top+(v.y+y/r.model.height*v.height)*b.height/r.canvas.height}}''',[x,y])
    pt=csspoint(620,200);page.mouse.move(**pt);page.wait_for_timeout(500)
    look=page.evaluate('demo.runtime.values.lookX');ear=page.evaluate('demo.runtime.values.earSwing');assert look>.7 and ear<-.1,(look,ear);print('pointer look+spring',look,ear)
    page.mouse.move(8,8);page.wait_for_timeout(1000);assert abs(page.evaluate('demo.runtime.values.lookX'))<.05
    # Hit the actual animated head center, then verify selected and triggered motion.
    hx,hy=page.evaluate('demo.runtime.matrices.get("head").slice(4,6)');pt=csspoint(hx,hy)
    page.mouse.click(**pt);page.wait_for_timeout(650)
    smile=page.evaluate('demo.runtime.values.smile');arm=page.evaluate('demo.runtime.values.armWave');assert smile>.55 and arm>.4,(smile,arm)
    page.screenshot(path=str(OUT/'greet.png'),full_page=True);print('head tap greet',smile,arm)
    # Drag actual scarf hit location; layer follows a parameter and returns on pointer up.
    sx,sy=page.evaluate('''()=>{const m=demo.runtime.matrices.get('scarfTail');return [m[2]*84+m[4],m[3]*84+m[5]]}''');pt=csspoint(sx,sy);target=csspoint(sx+80,sy)
    page.mouse.move(**pt);page.mouse.down();page.mouse.move(**target,steps=8);page.wait_for_timeout(250)
    tug=page.evaluate('demo.runtime.values.tug');assert tug>.4,tug;page.mouse.up();page.wait_for_timeout(400);assert abs(page.evaluate('demo.runtime.values.tug'))<.05;print('scarf drag/release',tug)
    # Invalid recipe must preserve the last visible runtime.
    page.locator('details').filter(has=page.locator('#recipe')).locator('summary').click();text=page.locator('#recipe');old=text.input_value();text.fill('{"version":999}');page.locator('#apply').click();page.wait_for_function('document.querySelector("#status").classList.contains("error")');assert page.evaluate('demo.runtime.drawables.length')==layers
    # Valid edit and portable export/import through the actual UI.
    config=json.loads(old);config['name']='Roundtrip test';text.fill(json.dumps(config));page.locator('#apply').click();page.wait_for_function('document.querySelector("#modelName").textContent==="Roundtrip test"')
    with page.expect_download() as d:page.locator('#export').click()
    export_path=OUT/'roundtrip.json';d.value.save_as(export_path);portable=json.loads(export_path.read_text());assert all(n['image'].startswith('data:image/png;base64,') for n in portable['nodes'] if 'image'in n)
    page.locator('#file').set_input_files(str(export_path));page.wait_for_function('document.querySelector("#status").textContent.includes("model loaded")');assert page.evaluate('demo.runtime.drawables.length')==layers
    assert not errors and not failed and not external,(errors,failed,external);print('invalid recipe rollback + export/import + zero external requests: PASS')
    mobile=browser.new_page(viewport={'width':390,'height':844},device_scale_factor=2,has_touch=True,is_mobile=True,accept_downloads=True)
    mobile_errors=[];mobile.on('pageerror',lambda e:mobile_errors.append(str(e)))
    mobile.goto(URL);mobile.wait_for_function('window.demo?.runtime?.drawables?.length >= 15');assert mobile.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    mobile.screenshot(path=str(OUT/'mobile.png'),full_page=True)
    pt=mobile.evaluate('''()=>{const r=demo.runtime,b=r.canvas.getBoundingClientRect(),v=r.viewport(),m=r.matrices.get('head');return {x:b.left+(v.x+m[4]/r.model.width*v.width)*b.width/r.canvas.width,y:b.top+(v.y+m[5]/r.model.height*v.height)*b.height/r.canvas.height}}''')
    mobile.touchscreen.tap(**pt);mobile.wait_for_timeout(650);assert mobile.evaluate('demo.runtime.values.smile')>.5;assert not mobile_errors,mobile_errors;print('mobile layout + touch greet: PASS')
    browser.close()
