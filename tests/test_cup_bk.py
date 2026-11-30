# 🏆 สายแข่ง 2v2 (30 พ.ย.): พนักงานกดเข้าร่วม (กรอกชื่อ+ยืนยัน) → แอดมินจับคู่ → ทุกคนเห็นคู่ → แอดมินกดเริ่ม → นัดแข่งพร้อมกัน → ผู้ชนะเจอกัน → แชมป์
# 5 คน = 3 ทีม (คนเศษคู่กับบอท) → รอบ 1: 1 นัด + 1 บาย → รอบชิง · รันเซิร์ฟเวอร์ PORT=3472 เอง (ADMINS=boss9, MATCH_SECS=14)
import asyncio, json, os, subprocess, time, urllib.request, urllib.error, shutil, sys
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));D=os.path.join(ROOT,'data');PORT='3472';URL='http://127.0.0.1:'+PORT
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
if os.path.exists(U): shutil.move(U,U+'.bkbak')
js="""const c=require('crypto'),s=c.randomBytes(16).toString('hex'),h=c.scryptSync('pass1234',s,32).toString('hex');
require('fs').mkdirSync(require('path').dirname(process.argv[1]),{recursive:true});require('fs').writeFileSync(process.argv[1],JSON.stringify({boss9:{lname:'boss9',name:'boss9',salt:s,hash:h,rp:0,updated:1,data:{coins:0,onv:2,owned:{},st:{},ach:{}}}}))"""
subprocess.run(['node','-e',js,U],check=True,cwd=ROOT)
srv=subprocess.Popen(['node','server.js'],cwd=ROOT,env={**os.environ,'PORT':PORT,'ADMINS':'boss9','MATCH_SECS':'14','BK_WAIT_MS':'8000'},stdout=subprocess.DEVNULL,stderr=subprocess.STDOUT);time.sleep(1.8)
NAMES=['เอ','บี','ซี','ดี','อี']
async def main():
    r=api('/api/login',{'name':'boss9','pass':'pass1234'});t=r.get('token');check(bool(t) and r.get('admin'),'เข้าสู่ระบบบัญชีแอดมิน')
    async with async_playwright() as pw:
        bs=[];errs=[]
        async def page(tok=None):
            b=await pw.chromium.launch();bs.append(b);pg=await (await b.new_context(viewport={'width':900,'height':700})).new_page()
            pg.on('pageerror',lambda e:errs.append(str(e)))
            await pg.add_init_script("localStorage.setItem('rotSeen','1');localStorage.setItem('trainNewsSeen','99')"+(f";localStorage.setItem('rsAuth',JSON.stringify({{name:'boss9',token:'{tok}'}}))" if tok else ''))
            await pg.goto(URL);await pg.wait_for_timeout(1200)
            if await pg.is_visible('#acGuest'): await pg.click('#acGuest');await pg.wait_for_timeout(200)
            return pg
        A=await page(t)
        await A.click('#playCup');await A.wait_for_function("CUPST&&CUPST.admin")
        await A.click('#cbNew');await A.wait_for_function("CUPST.bk.open")
        await A.click('#cbOpen');await A.wait_for_timeout(300)
        P=[]
        for nm in NAMES:
            pg=await page();P.append(pg)
            await pg.click('#playCup');await pg.wait_for_function("CUPST&&CUPST.bk.open")
            await pg.click('#cbOpen');await pg.fill('#cupNm',nm);await pg.click('#cupNx');await pg.click('#cupOk')
            await pg.wait_for_function("CUPST&&CUPST.bk.you>0")
        await A.wait_for_function("CUPST.bk.members.length===5");txt=await A.inner_text('#sheetBody')
        check(all(n in txt for n in NAMES) and 'จับคู่อัตโนมัติ (5 คน)' in txt,'แอดมินเห็นผู้เข้าแข่งครบ 5 คน + ปุ่มจับคู่')
        txt=await P[0].inner_text('#sheetBody');check('รอแอดมินกดจับคู่' in txt and 'จับคู่อัตโนมัติ' not in txt,'พนักงาน: รอแอดมินจับคู่ (ไม่มีปุ่มแอดมิน)')
        await A.click('#bkPair');await A.wait_for_function("CUPST.bk.phase==='paired'")
        bk=await A.evaluate("CUPST.bk");check(len(bk['teams'])==3 and sum(1 for tm in bk['teams'] if 0 in tm['m'])==1,'จับคู่: 3 ทีม (คนเศษคู่กับบอท) '+str([tm['m'] for tm in bk['teams']]))
        await P[0].wait_for_timeout(400)
        seen=0
        for pg in P:
            tx=await pg.inner_text('#sheetBody');seen+=('คู่กับ' in tx and 'รอแอดมินกดเริ่ม' in tx)
        check(seen==5,'ทุกคนเห็นว่าคู่กับใครก่อนเริ่ม ('+str(seen)+'/5)')
        tr=await P[0].evaluate("[document.querySelectorAll('#sheetBody .bkx:not(.q)').length,document.querySelectorAll('#sheetBody .bkx.q').length,document.querySelectorAll('#sheetBody .bkx.mine').length,!!document.querySelector('#sheetBody .bkcup')]")
        check(tr[0]==2 and tr[1]==1 and tr[3],'แผนผังสายแข่ง: รอบ 1 สองกล่อง (นัด + บาย) + รอบชิงรอผู้ชนะ + 🏆 '+str(tr))
        check(await A.is_visible('#bkStart') and await A.is_visible('#bkRe'),'แอดมินมีปุ่ม ▶ เริ่ม / 🔄 จับคู่ใหม่')
        await A.click('#bkStart');await A.wait_for_function("CUPST.bk.phase==='round'")
        bk=await A.evaluate("CUPST.bk");r1=bk['rounds'][0];check(len(r1)==2 and r1[1]['st']=='bye','รอบ 1: 1 นัด + 1 บาย')
        mids={tm['tid']:tm['m'] for tm in bk['teams']};inmatch=set(mids[r1[0]['a']]+mids[r1[0]['b']]);bye=set(mids[r1[1]['a']])
        you=[await pg.evaluate("CUPST.bk.you") for pg in P]
        M=[P[i] for i in range(5) if you[i] in inmatch];Y=[P[i] for i in range(5) if you[i] in bye]
        for pg in M: await pg.wait_for_function("NET&&NET.cup==='bk'&&NET.phase==='play'&&state==='play'",timeout=20000)
        check(len(M)==4,'คนในนัดถูกพาเข้าห้องแข่งเองแล้วเริ่ม (4 คน)')
        tm=await M[0].evaluate("[...NET.players.values()].filter(p=>!p.spec).map(p=>p.team+':'+p.name).sort()");check(len(tm)==4,'ห้องนัดมีคนจริง 4 คน ชื่อพนักงาน '+str(tm))
        nb=await M[0].evaluate("worms.filter(w=>w.isBot).length");check(nb==0,'ไม่มีบอท/นักล่ากลาง (ทีมครบ)')
        # คนได้บายกด 👁 ดูนัด
        await Y[0].wait_for_function("document.querySelector('#sheetBody [data-w]')",timeout=5000);await Y[0].click('#sheetBody [data-w]')
        await Y[0].wait_for_function("NET&&NET.spec&&state==='play'&&SPEC.on&&!!specFix()",timeout=10000);check(True,'คนได้บายกด 👁 ดูนัดที่กำลังแข่ง (เปลี่ยนคนได้)')
        await Y[0].click('#specR')
        # จบนัด → กลับหน้าสายแข่ง → รอบชิง
        for pg in M: await pg.wait_for_function("NET&&NET.phase==='done'",timeout=30000)
        tt=await M[0].inner_text('#sheetBody');check('กลับไปสายแข่ง' in tt,'จบนัด → หน้าสรุปผล + ปุ่มกลับสายแข่ง')
        await A.wait_for_function("CUPST.bk.phase==='between'",timeout=10000);check(True,'ทุกนัดจบ → รอแอดมินกดรอบต่อไป')
        await A.evaluate("openSheet('🤝 สายแข่ง 2v2',renderBk);0");await A.wait_for_timeout(300)
        tr=await A.evaluate("[document.querySelectorAll('#sheetBody .bkx:not(.q)').length,document.querySelectorAll('#sheetBody .bkx .win').length]")
        check(tr[0]==3 and tr[1]>=1,'จบรอบ 1 → ผู้ชนะขึ้นไปเป็นคู่รอบชิงในแผนผัง '+str(tr))
        for pg in M+Y: await pg.evaluate("if(NET){netLeave(true);toMenu()}openSheet('🤝 สายแข่ง 2v2',renderBk);0")
        await A.evaluate("openSheet('🤝 สายแข่ง 2v2',renderBk);0");await A.wait_for_timeout(300);await A.click('#bkStart')
        await A.wait_for_function("CUPST.bk.phase==='round'&&CUPST.bk.cur===1")
        bk=await A.evaluate("CUPST.bk");fin=bk['rounds'][1];check(len(fin)==1 and fin[0]['b']==r1[1]['a'],'รอบชิง: ผู้ชนะรอบ 1 vs ทีมที่ได้บาย')
        F=[P[i] for i in range(5) if you[i] in set(mids[fin[0]['a']]+mids[fin[0]['b']])]
        for pg in F: await pg.wait_for_function("NET&&NET.cup==='bk'&&NET.phase==='play'",timeout=20000)
        nb=await F[0].evaluate("[...NET.bots.values()].filter(b=>!b.hunter).length");hb=await F[0].evaluate("[...NET.bots.values()].filter(b=>b.hunter).length")
        check(nb==1 and hb==0,'รอบชิง: บอทเติมให้คนเศษ 1 ตัว ไม่มีนักล่ากลาง ('+str(nb)+','+str(hb)+')')
        await A.wait_for_function("CUPST.bk.phase==='done'",timeout=40000)
        await A.evaluate("openSheet('🤝 สายแข่ง 2v2',renderBk);0");await A.wait_for_timeout(200)
        txt=await A.inner_text('#sheetBody');check('แชมป์' in txt,'ได้แชมป์ → แสดง 🏆 แชมป์')
        coins=[await pg.evaluate("[prof.coins,prof.rp]") for pg in P];check(all(c==[0,0] for c in coins),'สายแข่งไม่ได้เหรียญ/RP '+str(coins))
        check(not errs,'ไม่มี error '+str(errs[:3]))
        for b in bs: await b.close()
try: asyncio.run(main())
finally:
    srv.terminate();srv.wait()
    if os.path.exists(U+'.bkbak'): shutil.move(U+'.bkbak',U)
    elif os.path.exists(U): os.remove(U)
print(f'{ok} ผ่าน · {bad} ไม่ผ่าน');print('PASS' if not bad else 'FAIL');sys.exit(1 if bad else 0)
