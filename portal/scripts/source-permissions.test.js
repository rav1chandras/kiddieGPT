const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SOURCE_KEYS, sourceRequestAllowed } = require('../lib/source-permissions');

test('source policy rejects restricted and mislabelled media', () => {
  const child = { sourcePermissions: Object.fromEntries(SOURCE_KEYS.map(k => [k, false])) };
  for (const sourceKind of SOURCE_KEYS) assert.equal(sourceRequestAllowed(child, { sourceKind }), false);
  assert.equal(sourceRequestAllowed(child, { sourceKind: 'text' }), true);
  assert.equal(sourceRequestAllowed(child, {}), false);
  assert.equal(sourceRequestAllowed(child, { sourceKind: 'text', input: [{ content: [{ type: 'input_image' }] }] }), false);
  assert.equal(sourceRequestAllowed({}, {}), true);
});

test('parent PIN controls sources per student and revokes existing phone capture', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-source-controls-'));
  Object.assign(process.env, { DB_DRIVER: 'file', DATA_DIR: dir, DATA_PATH: path.join(dir,'state.json'),
    ADMIN_EMAIL:'admin@gmail.com', ADMIN_PASSWORD:'test-password', REQUIRE_AUTH:'true',
    STRIPE_SECRET_KEY:'',STRIPE_WEBHOOK_SECRET:'',POSTMARK_SERVER_TOKEN:'',SMTP_HOST:'',AUTOPILOT_ENABLED:'false',ACTIVITY_LOG:'off' });
  const { app, initPersistence } = require('../lib/app');
  await initPersistence();
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening',resolve));
  const state = () => JSON.parse(fs.readFileSync(process.env.DATA_PATH,'utf8'));
  let token;
  const call = async (url, body, status=200, method='POST', auth=token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`,{
      method,headers:{'Content-Type':'application/json',...(auth?{Authorization:`Bearer ${auth}`}:{})},
      ...(method==='GET'?{}:{body:JSON.stringify(body)})
    });
    const data=await response.json();
    assert.equal(response.status,status,`${url}: ${JSON.stringify(data)}`);
    return data;
  };
  try {
    await call('/api/auth/signup',{email:'source@gmail.com',name:'Parent',password:'test-password'});
    const otp=state().emailLogs[0].preview.match(/\b\d{6}\b/)[0];
    token=(await call('/api/auth/verify-otp',{email:'source@gmail.com',otp})).token;
    await call('/api/parent/consent',{accepted:true});
    const saved=await call('/api/parent/family/profile',{children:[{studentName:'Ava',grade:5},{studentName:'Ben',grade:7}]},200,'PUT');
    const [a,b]=saved.family.children.map(child=>child.id);
    await call('/api/capture/session',{childId:a},402);
    const subscribed=state();
    subscribed.families.find(f=>f.email==='source@gmail.com').subscriptionStatus='active';
    fs.writeFileSync(process.env.DATA_PATH,JSON.stringify(subscribed));
    const capture=await call('/api/capture/session',{childId:a});
    const permissions=Object.fromEntries(SOURCE_KEYS.map(k=>[k,false]));
    const payload={childId:a,permissions,pin:'123456'};
    await call('/api/parent/source-permissions',payload,403,'PUT');
    await call('/api/parent/lock',{action:'setup',pin:'123456',childId:a},403);
    await call('/api/parent/lock',{action:'setup',pin:'123456',childId:a,parentPassword:'test-password'});
    await call('/api/parent/source-permissions',{...payload,parentPassword:'test-password'},200,'PUT');
    await call('/api/parent/source-permissions',{...payload,pin:'999999'},403,'PUT');
    await call('/api/parent/source-permissions',{...payload,childId:'foreign'},404,'PUT');
    const ent=await call('/api/entitlements/me',null,200,'GET');
    assert.equal(ent.sourcePinConfigured,true);
    assert.equal(ent.parentLockConfigured,true);
    assert.deepEqual(ent.children.find(c=>c.id===a).sourcePermissions,permissions);
    assert.equal(ent.children.find(c=>c.id===b).sourcePermissions.localFile,true);
    assert.equal(JSON.stringify(ent).includes('sourcePinHash'),false);
    await call('/api/capture/session',{childId:a},403);
    await call(`/api/capture/${capture.token}/image`,{image:'not-uploaded'},403,'POST','');
    for(const sourceKind of SOURCE_KEYS){
      const data=await call('/api/ai/responses',{childId:a,sourceKind,input:[]},403);
      assert.equal(data.error,'source_disabled');
    }
    await call('/api/ai/speech',{childId:a,sourceKind:'localFile',text:'test'},403);
    await call('/api/parent/family/profile',{children:[{id:a,studentName:'Ava',grade:5,sourcePermissions:{localFile:true}}]},200,'PUT');
    assert.equal(state().families.find(f=>f.email==='source@gmail.com').children[0].sourcePermissions.localFile,false);
    // The same server PIN now unlocks answers and edits sources.
    await call('/api/parent/lock',{action:'verify',pin:'123456'});
    await call('/api/parent/lock',{action:'answer-lock',pin:'123456',childId:a,enabled:false});
    assert.equal((await call('/api/entitlements/me',null,200,'GET')).children[0].answerLockEnabled,false);
    await call('/api/parent/source-permissions',payload,200,'PUT');
    const passwordToken=(await call('/api/auth/login',{email:'source@gmail.com',password:'test-password',role:'parent'})).token;
    await call('/api/parent/lock',{action:'reset',pin:'654321'},403,'POST',passwordToken);
    const crypto = require('node:crypto');
    const randomInt = crypto.randomInt;
    try {
      crypto.randomInt = () => 123456;
      await call('/api/auth/parent-lock/otp/request',{email:'source@gmail.com'});
    } finally { crypto.randomInt = randomInt; }
    const recoveryCode='123456';
    await call('/api/auth/otp/verify',{email:'source@gmail.com',otp:recoveryCode},400);
    const recoveryToken=(await call('/api/auth/parent-lock/otp/verify',{email:'source@gmail.com',otp:recoveryCode})).token;
    await call('/api/account/controls',{},403,'PUT',recoveryToken);
    await call('/api/parent/lock',{action:'reset',pin:'654321'},200,'POST',recoveryToken);
    await call('/api/parent/lock',{action:'reset',pin:'222222'},403,'POST',recoveryToken);
    await call('/api/parent/lock',{action:'verify',pin:'123456'},403);
    await call('/api/parent/lock',{action:'verify',pin:'654321'});
    await call('/api/parent/source-permissions',{...payload,pin:'123456'},403,'PUT');
    payload.pin='654321';
    await call('/api/parent/source-permissions',payload,200,'PUT');
    for(let i=0;i<5;i++) await call('/api/parent/source-permissions',{...payload,pin:'999999'},403,'PUT');
    await call('/api/parent/source-permissions',payload,429,'PUT');
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
