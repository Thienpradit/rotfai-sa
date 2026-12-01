# 🏆 ห้องแข่งขัน ⚔️ ทุกคนสู้กัน (30 พ.ย.): แอดมินเปิดห้อง → พนักงานกรอกชื่อ+ยืนยัน → ห้องรอชนไม่ตาย → แอดมินกดเริ่ม → ตายแล้วดูคนอื่น ◀ ▶ → คนสุดท้ายชนะ
# รันเซิร์ฟเวอร์ PORT=3471 เอง (ADMINS=boss9) · สำรอง/คืน data/users.json
import asyncio, json, os, subprocess, time, urllib.request, urllib.error, shutil, sys
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));D=os.path.join(ROOT,'data');PORT='3471';URL='http://127.0.0.1:'+PORT
U=os.path.join(D,'users.json')
ok=0;bad=0
def check(c,msg):
    global ok,bad
    if c: ok+=1;print('  ✓',msg)
    else: bad+=1;print('  ✗',msg)
def api(path,body=None):
    req=urllib.request.Request(URL+path,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read())
    except urllib.error.HTTPError as e: return {'_status':e.code,**json.loads(e.read() or b'{}')}
if os.path.exists(U): shutil.move(U,U+'.cupbak')
js="""const c=require('crypto'),s=c.randomBytes(16).toString('hex'),h=c.scryptSync('pass1234',s,32).toString('hex');
require('fs').mkdirSync(require('path').dirname(process.argv[1]),{recursive:true});require('fs').writeFileSync(process.argv[1],JSON.stringify({boss9:{lname:'boss9',name:'boss9',salt:s,hash:h,rp:0,updated:1,data:{coins:0,onv:2,owned:{},st:{},ach:{}}}}))"""
subprocess.run(['node','-e',js,U],check=True,cwd=ROOT)
srv=subprocess.Popen(['node','server.js'],cwd=ROOT,env={**os.environ,'PORT':PORT,'ADMINS':'boss9','CUP_SECS':'90'},stdout=subprocess.DEVNULL,stderr=subprocess.STDOUT);time.sleep(1.8)
async def main():
    r=api('/api/login',{'name':'boss9','pass':'pass1234'});t=r.get('token');check(bool(t) and r.get('admin'),'เข้าสู่ระบบบัญชีแอดมิน')
    async with async_playwright() as pw:
        bs=[];errs=[]
        async def page(tok=None):
            b=await pw.chromium.launch();bs.append(b);pg=await (await b.new_context(viewport={'width':900,'height':700})).new_page()
            pg.on('pageerror',lambda e:errs.append(str(e)))
            if tok: await pg.add_init_script(f"localStorage.setItem('rsAuth',JSON.stringify({{name:'boss9',token:'{tok}'}}))")
            await pg.add_init_script("localStorage.setItem('rotSeen','1');localStorage.setItem('trainNewsSeen','99')");await pg.goto(URL);await pg.wait_for_timeout(1200)
            if await pg.is_visible('#acGuest'): await pg.click('#acGuest');await pg.wait_for_timeout(200)
            return pg
        A=await page(t)
        await A.click('#playCup');await A.wait_for_function("CUPST&&CUPST.admin")
        check(await A.is_visible('#cfOpen'),'แอดมินเห็นปุ่มเปิดห้อง')
        await A.click('#cfOpen');await A.wait_for_function("CUPST.ffa.open")
        P=[]
        for nm in ['สมชาย','สมหญิง','มานี']:
            pg=await page();P.append(pg)
            await pg.click('#playCup');await pg.wait_for_function("CUPST&&CUPST.ffa.open")
            check(not await pg.is_visible('#cfOpen'),nm+': คนทั่วไปไม่เห็นปุ่มแอดมิน') if nm=='สมชาย' else None
            await pg.click('#cfJoin');await pg.fill('#cupNm',nm);await pg.click('#cupNx')
            txt=await pg.inner_text('#sheetBody');check(nm in txt and 'ยืนยัน' in txt,nm+': หน้ายืนยันชื่อพนักงาน')
            await pg.click('#cupOk');await pg.wait_for_function("NET&&NET.cup==='ffa'&&state==='play'&&player&&player.alive")
        names=await P[0].evaluate("[...NET.players.values()].map(p=>p.name)");check(set(['สมชาย','สมหญิง','มานี'])<=set(names),'ชื่อในห้อง = ชื่อพนักงานที่ยืนยัน '+str(names))
        # ห้องรอ: ชนไม่ตาย
        r=await P[0].evaluate("(()=>{const id=NET.id;player.die(null);return [player.alive,state,NET.phase,player.ghost>0]})()")
        check(r[0] and r[1]=='play' and r[2]=='wait' and r[3],'ห้องรอ: โดนชน/ตก = ไม่ตาย (ย้ายที่ใหม่ เป็นผี) '+str(r))
        await P[0].wait_for_timeout(600)
        hud=await P[0].inner_text('#cupHud');check('รอแอดมิน' in hud,'HUD: รอแอดมินกดเริ่ม')
        # แอดมินเข้าห้องแบบผู้ควบคุม → กดเริ่ม
        await A.click('#cfWatch');await A.wait_for_function("NET&&NET.cup==='ffa'&&NET.spec&&NET.admin")
        check(await A.is_visible('#cupGo') and await A.is_visible('#specBar'),'แอดมินมีปุ่ม ▶ เริ่มแข่ง + ดูผู้เล่นได้')
        sp0=await A.evaluate("SPEC.id");await A.click('#specR');sp1=await A.evaluate("SPEC.id");check(sp0!=sp1 and sp1,'กด ▶ เปลี่ยนคนที่ดู')
        await A.click('#cupGo')
        for pg in P: await pg.wait_for_function("NET.phase==='play'&&player&&player.alive")
        check(True,'แอดมินกดเริ่ม → ทุกคนเริ่มแข่ง')
        for pg in P: await pg.evaluate("player.ghost=0;player.safe=0;0")
        # สมชายตาย → ไม่ออกจากเกม ดูคนที่เหลือ
        hud0=await P[1].inner_text('#cupHud');f0=await P[1].evaluate('[NET.fin,NET.ar,WR]')
        check('⏱' not in hud0 and not f0[0] and f0[1]==f0[2],'3 คน: ไม่จับเวลา วงยังไม่หด '+str(f0))
        coins0=await P[0].evaluate("[prof.coins,prof.rp]")
        await P[0].evaluate("player.die(null);0");await P[0].wait_for_timeout(1500)
        r=await P[0].evaluate("[!!NET,state,SPEC.on,!!specFix(),document.getElementById('specBar').classList.contains('hidden')]")
        check(r[0] and r[1]=='play' and r[2] and r[3] and not r[4],'ตายแล้วไม่ออกจากเกม → ดูคนที่เหลือ '+str(r))
        a=await P[0].evaluate("SPEC.id");await P[0].keyboard.press('ArrowRight');b2=await P[0].evaluate("SPEC.id");check(a!=b2,'กด → เปลี่ยนคนที่ดู')
        await P[0].wait_for_timeout(500)
        hud=await P[1].inner_text('#cupHud');check('2' in hud and 'เหลือ' in hud,'HUD คนอื่น: เหลือ 2 คน '+hud.replace('\n',' '))
        await P[1].wait_for_timeout(1200);hud=await P[1].inner_text('#cupHud');f1=await P[1].evaluate('[NET.fin,NET.ar,WR,NET.timeLeft,AR]')
        check('⏱' in hud and f1[0]==1 and 80<f1[3]<=90,'เหลือ 2 คน → จับเวลา '+str(f1))
        check(f1[2]*.3<=f1[1]<f1[2] and f1[2]-f1[1]<60 and abs(f1[4]-f1[1])<2,'วงหดช้า ๆ ไม่ต่ำกว่า 30% '+str(f1))
        # สมหญิงตาย → มานีชนะ
        await P[1].evaluate("player.die(null);0");await P[2].wait_for_function("document.getElementById('sheetTitle').textContent.includes('มานี')",timeout=8000)
        txt=await P[2].inner_text('#sheetBody');check('คุณคือผู้ชนะ' in txt,'มานี: คุณคือผู้ชนะ')
        txt=await P[0].inner_text('#sheetBody');check('มานี' in txt and 'สมหญิง' in txt,'สมชายเห็นผลอันดับ')
        r=await P[0].evaluate("[NET.phase,!!player,SPEC.on,prof.coins,prof.rp]")
        check(r[0]=='wait' and not r[1] and not r[2],'จบรอบ → ดูผล (ไม่เกิดใหม่เล่นต่อ) '+str(r))
        await P[0].click('#crOk');await P[0].wait_for_function("state==='menu'&&!NET",timeout=5000);check(True,'กดตกลง → ออกจากห้องแข่ง กลับหน้าแรก')
        check([r[3],r[4]]==coins0,'ห้องแข่งไม่ได้เหรียญ/RP')
        # แอดมินปิดห้อง → ทุกคนกลับหน้าแรก
        await A.evaluate("netSend({t:'cupClose',k:'ffa'});0");await P[2].wait_for_function("state==='menu'&&!NET",timeout=5000)
        check(True,'แอดมินปิดห้อง → ทุกคนกลับหน้าแรก')
        check(not errs,'ไม่มี error '+str(errs[:3]))
        for b in bs: await b.close()
try: asyncio.run(main())
finally:
    srv.terminate();srv.wait()
    if os.path.exists(U+'.cupbak'): shutil.move(U+'.cupbak',U)
    elif os.path.exists(U): os.remove(U)
print(f'{ok} ผ่าน · {bad} ไม่ผ่าน');print('PASS' if not bad else 'FAIL');sys.exit(1 if bad else 0)
