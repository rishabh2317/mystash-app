import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instagramPreviewUrl, INSTAGRAM_PREVIEW_SCRIPT } from './collectionPreview';

test('only loads canonical Instagram embeds for the collection preview', () => {
  for (const segment of ['reel', 'reels', 'p', 'tv']) {
    assert.equal(instagramPreviewUrl('https://instagram.com/' + segment + '/a_B-123/embed/?tracking=true'),
      'https://www.instagram.com/p/a_B-123/embed/?captioned=0');
  }
  for (const url of ['https://example.com/p/abc', 'https://instagram.com.example.com/p/abc', 'invalid']) {
    assert.equal(instagramPreviewUrl(url), null);
  }
});

test('Instagram preview hides the widget, disables controls and waits for playback', async () => {
  const messages: string[] = [];
  const style = {textContent:''};
  const video = {
    controls:true, muted:false, loop:false, paused:true, readyState:0,
    play: async () => {}, setAttribute() {}, addEventListener() {},
  };
  const run = new Function('location','document','window','MutationObserver','setTimeout',INSTAGRAM_PREVIEW_SCRIPT);
  const render = () => run({hostname:'www.instagram.com',pathname:'/p/abc/embed/'},
    {createElement:()=>style,head:{appendChild(){}},querySelector:(name:string)=>name==='video'?video:null},
    {ReactNativeWebView:{postMessage:(msg:string)=>messages.push(msg)}},class {observe(){}},()=>{});
  render();
  await Promise.resolve();
  assert.equal(video.controls,false);
  assert.ok(video.muted && video.loop);
  assert.match(style.textContent,/visibility:hidden/);
  assert.deepEqual(messages,[]);
  video.paused=false;
  video.readyState=3;
  render();
  await Promise.resolve();
  assert.deepEqual(messages,['firstFrame']);
});
