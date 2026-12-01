import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Execute the actual preference helpers and API. No DOM, mock page or renderer.
const source=readFileSync(new URL('../source/appearance.js',import.meta.url),'utf8');
const start=source.indexOf('  const defaults = '),end=source.indexOf('  let preferences;');
const apiStart=source.indexOf('  const api = {'),apiEnd=source.indexOf('    setTheme: changeTheme,',apiStart);
const resetStart=source.indexOf('    async reset() {',apiStart),resetEnd=source.indexOf('\n  };',resetStart);
const comparisonStart=source.indexOf('  const materialKeys = '),comparisonEnd=source.indexOf('\n  const onStorage',comparisonStart);
assert.ok(start>=0&&end>start&&apiStart>end&&apiEnd>apiStart&&resetStart>apiEnd&&resetEnd>resetStart&&comparisonStart>=0&&comparisonEnd>comparisonStart);
const factory=new Function('builtins','initial',`
// Preference-only fixture: native theme supplies no resolved override, so the
// actual helpers resolve the explicit preference; no browser renderer is used.
const ctx={theme:{getTheme:()=>({})}},window={matchMedia:()=>({matches:false})},document={body:{hasAttribute:()=>false}};
const cancelAnimationFrame=()=>{};
${source.slice(start,end)}
${source.slice(comparisonStart,comparisonEnd)}
let preferences=normalize(initial),disposed=false,notice='',revision=0,saves=0,themeRequestRevision=0,queued=0,activeThemeMode=effectiveTheme(preferences.theme);
const announceMode=()=>{},applyTokens=()=>{},persist=()=>{saves++;},schedule=()=>{},sync=()=>{};
const readThemePreference=()=>preferences.theme,changeTheme=async()=>{};
${source.slice(apiStart,apiEnd)}
${source.slice(resetStart,resetEnd)}
};
return {api,normalize,windowSurfaceOpacity,composerSceneLayers,composerCutoutInset,composerBackdropFilter,stats:()=>({saves})};
`);
const model=initial=>factory([],initial||{});

// Exercise the actual material-routing functions with role flags only. This
// checks policy, including a surface that is both a portal and composer-owned;
// it does not emulate DOM geometry, CSS selectors or browser rendering.
const routingSource=['surfaceMode','surfaceZone','surfaceOpacity'].map(name=>{
  const line=source.split('\n').find(line=>line.trimStart().startsWith(`const ${name} = `));
  assert.ok(line,`${name} must be the runtime routing function`);
  return line;
}).join('\n');
const routing=new Function('p','flags',`
const windowAlpha=p.windowOpacity*p.opacity,rightOpacity=p.rightOpacity;
const rightGlass=p.rightLinked?p.glass:p.rightGlass;
const contextGlass=p.contextGlass==='follow'?rightGlass:p.contextGlass;
const isContextCard=()=>flags.includes('context'),isComposer=()=>flags.includes('composer');
const isWindow=()=>flags.includes('window'),isRight=()=>flags.includes('right');
const isHeader=()=>flags.includes('header'),isRightHeader=()=>flags.includes('header-right');
${routingSource}
return {material:surfaceMode(null),zone:surfaceZone(null),opacity:surfaceOpacity(null)};
`);

test('composer-owned slash menus and model portals follow input material and alpha instead of generic window settings',()=>{
  for(const glass of ['off','liquid','frosted']) for(const composerGlass of ['liquid','frosted']){
    const {api}=model({glass,rightLinked:false,rightGlass:glass,composerGlass});
    for(const composerOpacity of [0,.27,.8,1]) for(const windowOpacity of [0,.13,1]){
      api.set({composerOpacity,windowOpacity,opacity:.21});
      for(const flags of [['composer'],['composer','window'],['composer','window','right']]){
        assert.deepEqual(routing(api.get(),flags),{material:composerGlass,zone:'composer',opacity:composerOpacity});
      }
    }
  }
});

test('open model portal routing follows the active input material memory and reset',()=>{
  const {api}=model();
  api.set({composerOpacity:.23});api.set({composerGlass:'frosted',composerOpacity:.64});
  assert.deepEqual(routing(api.get(),['composer','window']),{material:'frosted',zone:'composer',opacity:.64});
  api.set({composerGlass:'liquid'});
  assert.deepEqual(routing(api.get(),['composer','window']),{material:'liquid',zone:'composer',opacity:.23});
  api.resetSetting('composerOpacity');assert.equal(routing(api.get(),['composer','window']).opacity,.8);
});

test('ordinary menus retain window routing and scene/header controls retain their own policy',()=>{
  const {api}=model({glass:'frosted',composerGlass:'liquid',opacity:.4,windowOpacity:.5,rightLinked:false,rightGlass:'liquid',rightOpacity:.7,headerLinked:false,rightHeaderOpacity:.3});
  const p=api.get();
  assert.deepEqual(routing(p,['window']),{material:'frosted',zone:'window',opacity:.2});
  assert.deepEqual(routing(p,['right']),{material:'liquid',zone:'right',opacity:.7});
  assert.deepEqual(routing(p,['header-right','right']),{material:'liquid',zone:'header-right',opacity:.3});
});

test('liquid surface defaults and reset use 50% while explicit saved alpha and scene stay independent',()=>{
  const {api}=model();
  assert.equal(api.get().opacity,.5);assert.equal(api.get().liquidOpacity,.5);
  assert.equal(api.getDefault('opacity'),.5);assert.equal(api.get().conversationOpacity,.5);
  for(const opacity of [0,.23,.8,1]){
    const saved=model({glass:'liquid',opacity}).api;
    assert.equal(saved.get().opacity,opacity);
    saved.set({glass:'frosted'});saved.set({glass:'liquid'});
    assert.equal(saved.get().opacity,opacity);
    saved.resetSetting('opacity');assert.equal(saved.get().opacity,.5);
  }
});

test('input material and each alpha persist independently of main/right materials and scene alpha',()=>{
  const {api}=model();
  assert.equal(api.get().composerGlass,'liquid');
  api.set({composerOpacity:.27});api.set({composerGlass:'frosted'});
  assert.equal(api.get().composerOpacity,.8);
  api.set({composerOpacity:.61});
  for(const glass of ['off','liquid','frosted']){
    api.set({glass,rightLinked:false,rightGlass:glass,conversationOpacity:.93,opacity:.12});
    assert.equal(api.get().composerGlass,'frosted');assert.equal(api.get().composerOpacity,.61);
  }
  const restored=model(JSON.parse(JSON.stringify(api.get()))).api;
  for(const [composerGlass,alpha] of [['liquid',.27],['frosted',.61],['liquid',.27]]){
    restored.set({composerGlass});assert.equal(restored.get().composerOpacity,alpha);
  }
  restored.set({composerGlass:'frosted',composerOpacity:0});
  restored.set({composerGlass:'liquid',composerOpacity:1});
  restored.set({composerGlass:'frosted'});assert.equal(restored.get().composerOpacity,0);
  restored.set({composerGlass:'liquid'});assert.equal(restored.get().composerOpacity,1);
});

test('legacy input keeps its material and alpha and new resets target only the active material',async()=>{
  for(const glass of ['liquid','frosted']) for(const composerOpacity of [0,.37,.8,1]){
    const {api}=model({glass,composerOpacity});
    assert.equal(api.get().composerGlass,glass);assert.equal(api.get().composerOpacity,composerOpacity);
  }
  const {api}=model();
  api.set({composerOpacity:.2});api.set({composerGlass:'frosted',composerOpacity:.4});
  api.resetSetting('composerOpacity');assert.equal(api.get().composerOpacity,.8);
  api.set({composerGlass:'liquid'});assert.equal(api.get().composerOpacity,.2);
  for(const invalid of [NaN,Infinity,'0.1',null,undefined]){
    api.set({composerOpacity:invalid});assert.equal(api.get().composerOpacity,.2);
  }
  await api.reset();assert.equal(api.get().composerGlass,'liquid');
  assert.equal(api.get().composerOpacity,.8);assert.equal(api.get().composerFrostOpacity,.8);
});

test('settings preview resolves the input material with its own readable diffusion and endpoints',()=>{
  const panel=readFileSync(new URL('../source/settings-panel.js',import.meta.url),'utf8');
  const helper=panel.slice(panel.indexOf('function saoPreviewSurface('),panel.indexOf('function saoPreviewHoleMask('));
  const preview=new Function(helper+';return saoPreviewSurface;')();
  assert.ok(Math.abs(parseFloat(preview(.8,0,'liquid',true).filter.slice(5))-19.2)<1e-12);
  assert.equal(preview(.8,0,'frosted',true).filter,'blur(25.6px)');
  for(const material of ['liquid','frosted']) for(const alpha of [0,1]) assert.equal(preview(alpha,24,material,true).filter,'none');
});

test('font defaults use system fonts and preserve explicit local family choices',async()=>{
  const panel=readFileSync(new URL('../source/settings-panel.js',import.meta.url),'utf8');
  const helper=panel.slice(panel.indexOf('function saoFontFamily('),panel.indexOf('// Product preview'));
  const stack=new Function(helper+';return saoFontFamily;')();
  assert.equal(stack('system-ui'),'system-ui,sans-serif');
  assert.equal(stack('Example Local Font'),'"Example Local Font",system-ui,sans-serif');
  const {api}=model();assert.equal(api.get().fontFamily,'system-ui');
  for(const fontFamily of ['方正兰亭圆_准','Example Local Font','思源黑体']){
    const saved=model({fontFamily}).api;assert.equal(saved.get().fontFamily,fontFamily);
    saved.resetSetting('fontFamily');assert.equal(saved.get().fontFamily,'system-ui');
  }
  api.set({fontFamily:'Example Local Font'});await api.reset();
  assert.equal(api.get().fontFamily,'system-ui');
});

test('composer defaults and field/global resets use 20% transparency without overwriting saved alpha',async()=>{
  const {api}=model();
  assert.equal(api.get().composerOpacity,.8);
  assert.equal(api.getDefault('composerOpacity'),.8);
  for(const composerOpacity of [0,.37,.8,.9,1]){
    const saved=model({composerOpacity}).api;
    assert.equal(saved.get().composerOpacity,composerOpacity);
    saved.set({componentOpacity:.43,conversationOpacity:.62});
    saved.resetSetting('composerOpacity');
    assert.equal(saved.get().composerOpacity,.8);
    assert.equal(saved.get().componentOpacity,.43);
    assert.equal(saved.get().conversationOpacity,.62);
  }
  api.set({composerOpacity:.31});await api.reset();
  assert.equal(api.get().composerOpacity,.8);
});

test('composer reading layer retains requested alpha independently of the scene beneath chat glyphs',()=>{
  const {composerSceneLayers}=model();
  for(const underlay of [0,.5,.7,.95,1]) for(const alpha of [0,.25,.9,1]){
    const layers=composerSceneLayers(alpha,underlay);
    assert.equal(layers.cardOpacity,alpha,`scene ${underlay}, input ${alpha}`);
    assert.equal(layers.continuous,false,'the input owns its requested alpha; endpoint/cutout policy is resolved separately');
    // A black glyph behind a white 90% input must retain only 10% contrast,
    // regardless of whether the main or right scene was darker/lighter.
    assert.equal(1-layers.cardOpacity,1-alpha);
  }
});

test('composer cutouts leave the page intact at endpoints and cover the AA join at fractional display scales',()=>{
  const {composerCutoutInset}=model();
  for(const dpr of [.5,.8,1,1.25,1.5,2,3,4]){
    for(const alpha of [0,1]) assert.equal(composerCutoutInset(alpha,dpr),null,'no independent scene-hole edge at either endpoint');
    for(const alpha of [.001,.2,.5,.8,.999]){
      const inset=composerCutoutInset(alpha,dpr);
      assert.ok(Number.isFinite(inset)&&inset>0);
      assert.ok(Math.abs(inset*dpr-1)<1e-12,'one physical pixel underlaps the host AA without moving its border box');
    }
  }
  for(const dpr of [undefined,0,-1,NaN,Infinity]) assert.equal(composerCutoutInset(.8,dpr),1);
});

test('composer diffusion resolves material strength, stronger user blur and genuinely clear/opaque endpoints',()=>{
  const {composerBackdropFilter}=model();
  assert.equal(composerBackdropFilter(.9,0),'blur(21.6px)');
  assert.equal(composerBackdropFilter(.9,0,true),'blur(28.8px)');
  for(const frost of [false,true]){
    assert.equal(composerBackdropFilter(.5,24,frost),'blur(24px)');
    for(const alpha of [0,1]) assert.equal(composerBackdropFilter(alpha,24,frost),'none');
    for(let percent=1;percent<100;percent++){
      const blur=Number(composerBackdropFilter(percent/100,0,frost).slice(5,-3));
      assert.ok(Number.isFinite(blur)&&blur>0&&blur<=32);
    }
  }
});

test('liquid header starts at 20% transparency while frosted and original retain their defaults',()=>{
  const {api}=model();
  assert.equal(api.get().headerOpacity,.80);
  assert.equal(api.getDefault('headerOpacity'),.80);
  for(const glass of ['frosted','off']){
    api.set({glass});assert.equal(api.get().headerOpacity,.40);assert.equal(api.getDefault('headerOpacity'),.40);
  }
  api.set({glass:'liquid'});assert.equal(api.get().headerOpacity,.80);
});

test('former untouched header default migrates to liquid 20% without touching independent right header',()=>{
  for(const glass of ['liquid','frosted']){
    const {api}=model({glass,headerOpacity:.40,headerLinked:false,rightHeaderOpacity:.18});
    assert.equal(api.get().headerOpacity,glass==='liquid'?.80:.40);
    assert.equal(api.get().rightHeaderOpacity,.18);
    assert.deepEqual(api.get().headerSceneProfiles,{});
    api.set({glass:'liquid'});assert.equal(api.get().headerOpacity,.80);
  }
});

test('legacy custom header including transparent and opaque endpoints survives reload',()=>{
  for(const headerOpacity of [0,.27,.72,1]){
    const {api}=model({headerOpacity});assert.equal(api.get().headerOpacity,headerOpacity);
    const reload=model(JSON.parse(JSON.stringify(api.get()))).api;
    assert.equal(reload.get().headerOpacity,headerOpacity);
    reload.set({glass:'frosted'});assert.equal(reload.get().headerOpacity,.40);
    reload.set({glass:'liquid'});assert.equal(reload.get().headerOpacity,headerOpacity);
  }
});

test('each header material retains its own edit including a new explicit old .40 value',()=>{
  const {api}=model();
  for(const [glass,headerOpacity] of [['liquid',.40],['frosted',.22],['off',.13]]) api.set({glass,headerOpacity});
  const reload=model(JSON.parse(JSON.stringify(api.get()))).api;
  for(const [glass,alpha] of [['liquid',.40],['frosted',.22],['off',.13]]){reload.set({glass});assert.equal(reload.get().headerOpacity,alpha);}
});

test('header field reset restores current material without erasing other material edits',()=>{
  const {api}=model();api.set({headerOpacity:.2});api.set({glass:'frosted',headerOpacity:.3});
  api.resetSetting('headerOpacity');assert.equal(api.get().headerOpacity,.40);
  api.set({glass:'liquid'});assert.equal(api.get().headerOpacity,.2);
  api.resetSetting('headerOpacity');assert.equal(api.get().headerOpacity,.80);
  assert.deepEqual(api.get().headerSceneProfiles,{});
});

test('full reset clears header profiles and returns to liquid 20%',async()=>{
  const {api}=model();api.set({headerOpacity:.1});api.set({glass:'frosted',headerOpacity:.2});await api.reset();
  assert.equal(api.get().glass,'liquid');assert.equal(api.get().headerOpacity,.80);assert.deepEqual(api.get().headerSceneProfiles,{});
});

test('combined material switch and header unlink copies the newly selected header',()=>{
  const {api}=model();api.set({glass:'frosted',headerLinked:false});
  assert.equal(api.get().headerOpacity,.40);assert.equal(api.get().rightHeaderOpacity,.40);
  api.set({headerLinked:true});api.set({glass:'liquid',headerOpacity:.61,headerLinked:false});
  assert.equal(api.get().headerOpacity,.61);assert.equal(api.get().rightHeaderOpacity,.61);
  api.set({headerLinked:true});api.set({glass:'frosted',headerLinked:false,rightHeaderOpacity:.11});
  assert.equal(api.get().rightHeaderOpacity,.11);
});

test('header profile get is detached and repeated edits do not save again',()=>{
  const {api,stats}=model();api.set({headerOpacity:.23});const count=stats().saves;
  const p=api.get();p.headerSceneProfiles.liquid.opacity=.99;
  assert.equal(api.get().headerOpacity,.23);api.set({headerOpacity:.23});assert.equal(stats().saves,count);
});

test('invalid header values cannot replace material defaults or introduce nonfinite alpha',()=>{
  for(const value of [NaN,Infinity,'0.1',null,undefined]){const {api}=model();api.set({headerOpacity:value});assert.equal(api.get().headerOpacity,.80);}
  const {normalize}=model();assert.equal(normalize({headerSceneProfiles:{liquid:{opacity:9}}}).headerOpacity,1);
  assert.equal(normalize({headerSceneProfiles:{liquid:{opacity:-1}}}).headerOpacity,0);
});

test('every surface and global-window percentage combines continuously including both endpoints',()=>{
  const {windowSurfaceOpacity}=model();
  for(let surface=0;surface<=100;surface++) for(let window=0;window<=100;window++){
    const alpha=windowSurfaceOpacity({opacity:1-surface/100,windowOpacity:1-window/100});
    assert.ok(Number.isFinite(alpha)&&alpha>=0&&alpha<=1);
    assert.ok(Math.abs(alpha-(1-surface/100)*(1-window/100))<1e-12);
    if(surface===100||window===100)assert.equal(alpha,0);
    if(window===0)assert.equal(alpha,1-surface/100);
  }
});

test('surface slider changes dialog fill while composer, component and conversation stay independent',()=>{
  for(const glass of ['liquid','frosted']){
    const {api,windowSurfaceOpacity}=model({glass,windowOpacity:.6,composerOpacity:.9,componentOpacity:.83,conversationOpacity:.5});
    for(const opacity of [1,.75,.25,0]){
      api.set({opacity});const p=api.get();assert.equal(windowSurfaceOpacity(p),opacity*.6);
      assert.deepEqual([p.composerOpacity,p.componentOpacity,p.conversationOpacity],[.9,.83,.5]);
    }
    api.resetSetting('windowOpacity');assert.equal(api.get().windowOpacity,1);
    api.resetSetting('opacity');assert.equal(windowSurfaceOpacity(api.get()),.50);
  }
});
