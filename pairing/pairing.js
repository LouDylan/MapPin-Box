'use strict';
const token = location.hash.slice(1);
history.replaceState(null, '', '/');
const $ = id => document.getElementById(id);
let zh = navigator.language.startsWith('zh');
let state = {stage:'connect'};
let sending = false;
let stopped = false;
const waiting = ['trust', 'services', 'image', 'wireless', 'phonePairing', 'locationCheck', 'records'];
const text = (en, cn) => zh ? cn : en;

function messages() {
  return {
    connect: [text('Pair your iPhone', '配对 iPhone'), text('Close the installer. Connect the board and one unlocked iPhone with USB data cables. Checking the board may restart it. Restore real GPS before you begin.', '关闭烧录窗口，用两根 USB 数据线连接盒子和一台已解锁的 iPhone。检查盒子时它可能重启，请先恢复真实定位。')],
    checking: [text('Checking your devices…', '正在核对设备…'), text('Keep both cables connected.', '请保持数据线连接。')],
    verified: [text('Check the board below', '确认下方盒子'), text('Continue to trust this computer and prepare wireless pairing. Keep your iPhone unlocked. A developer image may need to be downloaded. You’ll confirm separately before saving to the board.', '继续后，请在 iPhone 上信任此电脑。助手会准备无线配对，首次可能需要联网下载开发者镜像。写入盒子前还会单独确认。')],
    trust: [text('Check your iPhone', '请查看 iPhone'), text('Unlock the phone. If asked, tap Trust and enter your passcode on the phone. Checking Developer Mode…', '请解锁手机，如有提示，轻点「信任」并在手机上输入密码。正在检查开发者模式…')],
    developer: [text('Turn on Developer Mode', '开启开发者模式'), text('On iPhone, open Settings → Privacy & Security → Developer Mode. Turn it on, restart when prompted, unlock and confirm. Then check again here.', '在 iPhone「设置 → 隐私与安全性 → 开发者模式」中打开开关。按提示重启，解锁后确认开启，再回来点「重新检查」。')],
    services: [text('Connecting to iPhone…', '正在连接 iPhone…'), text('Keep the phone unlocked and connected by USB.', '请保持手机解锁并连接 USB。')],
    image: [text('Preparing the developer image…', '正在准备开发者镜像…'), text('The first download and verification may take a few minutes. Keep your computer online.', '首次下载和验证可能需要几分钟。请保持电脑联网。')],
    wireless: [text('Preparing wireless access…', '正在准备无线连接…'), text('Keep the iPhone unlocked and connected.', '请保持 iPhone 解锁和连接。')],
    phonePairing: [text('Check for a pairing request', '请查看手机上的配对请求'), text('If your iPhone asks to pair, confirm on the phone. Keep the USB cable connected.', '若 iPhone 弹出配对请求，请在手机上确认，保持 USB 连接。')],
    locationCheck: [text('Checking location services…', '正在检查定位服务…'), text('This check does not change your location.', '检查不会更改手机位置。')],
    records: [text('Verifying pairing records…', '正在核对配对资料…'), text('Your board will only be updated after you confirm.', '确认写入后才会更改盒子配对。')],
    cancelling: [text('Cancelling…', '正在取消…'), text('Stopping the current check.', '正在停止当前检查。')],
    cancelled: [text('Setup cancelled', '已取消'), text('No pairing was written to the board. Reopen setup when you are ready.', '未向盒子写入配对。准备好后可重新开始。')],
    serviceTimeout: [text('Service preparation timed out', '准备定位服务超时'), text('Check your internet connection and look for any pending prompts on the phone. No pairing was written to the board.', '请检查电脑网络和 iPhone 上的确认提示。未向盒子写入配对。')],
    ready: [text('Save pairing to this board?', '将配对写入这个盒子？'), text('Developer Mode and location services are ready. Saving replaces any existing phone pairing and may restart the board.', '开发者模式和定位服务已就绪。写入会替换盒子里的原有手机配对，盒子可能重启。')],
    writing: [text('Saving pairing…', '正在写入配对…'), text('Keep both devices connected until the board confirms.', '请保持两台设备连接，等待盒子确认。')],
    done: [text('iPhone paired', 'iPhone 已配对'), text('Unplug your phone and keep the board powered. Join MapinBox-XXXX on iPhone (default password 88888888). Open http://mapinbox.local/ in Safari. If needed, use http://192.168.71.1/.', '拔下手机数据线，保持盒子供电。iPhone 连接 MapinBox-XXXX 热点（初始密码 88888888），用 Safari 打开 http://mapinbox.local/。备用地址为 http://192.168.71.1/。')],
    repaired: [text('Location services are ready', '定位服务已恢复'), text('Reconnect your iPhone to the board’s hotspot. The board pairing and your location are unchanged.', '请让 iPhone 重新连接盒子热点。盒子配对和手机位置均未更改。')],
    unsupported: [text('Check your iPhone version', '检查 iPhone 系统版本'), text('USB setup requires an iPhone with iOS 17.4 or later.', 'USB 配对需要运行 iOS 17.4 或更新系统的 iPhone。')],
    changed: [text('Check the USB connections', '请重新确认 USB 连接'), text('The phone or board could not be verified. Connect only the intended devices, unlock the iPhone and start over.', '无法确认还是原来的设备。请只连接目标设备，解锁 iPhone 后重新开始。')],
    upgrade: [text('Update the board first', '请先更新盒子固件'), text('This firmware did not confirm the board model and pairing status. Back up your board and install the latest firmware over USB without erasing.', '当前固件无法确认板型和配对状态。请先备份，再用网页烧录器通过 USB 升级，保留数据。')],
    boardError: [text('No response from the board', '无法读取盒子信息'), text('Close the installer and any serial monitor. Check the USB cable, the UART port and the installed firmware.', '请关闭烧录窗口和串口工具，检查 USB 数据线、UART 接口以及盒子固件。')],
    trustError: [text('iPhone is not ready', 'iPhone 尚未就绪'), text('Reconnect, unlock and accept Trust on your iPhone. Try again after it finishes restarting.', '重新连接并解锁手机，按提示信任此电脑。如刚刚重启，请等待开机完成后重试。')],
    revealError: [text('Could not show the switch', '未能显示开关'), text('Unlock your iPhone, reconnect it and check Privacy & Security again.', '请解锁并重新连接 iPhone，再次查看「隐私与安全性」。')],
    serviceError: [text('Couldn’t prepare services', '定位服务准备未完成'), text('Keep iPhone unlocked, confirm any pairing prompt and check your internet connection before retrying.', '请保持 iPhone 解锁，确认手机上的配对提示，检查电脑网络后重试。')],
    occupied: [text('The board is busy', '盒子正在忙'), text('Restore real GPS and wait for other operations to finish before starting again.', '请先恢复真实定位，等盒子当前操作结束后再试。')],
    unconfirmed: [text('Save not confirmed', '未收到写入成功确认'), text('The board may have saved the pairing. Check its status before trying again.', '配对可能已经写入。请先查看盒子里的配对状态，再决定是否重试。')],
    closed: [text('Assistant closed', '助手已退出'), text('You can close this tab.', '现在可以关闭页面。')],
    expired: [text('Reopen MapinBox Pairing', '请重新打开配对助手'), text('The local session has ended. Close this page and open the app again.', '本机连接已失效。请关闭页面，重新打开配对助手。')],
  };
}

function render() {
  const {stage, busy, phones, ports, repair, board, ios, paired} = state;
  const end = stage === 'done' || stage === 'repaired' || stopped;
  const [title, hint] = messages()[stage];
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  $('lang').textContent = zh ? 'EN' : '中文';
  document.title = title + ' · MapinBox';
  $('title').textContent = title;
  $('title').classList.toggle('busy', !!busy);
  $('hint').textContent = stage === 'ready' && paired === false
    ? text('Developer Mode and location services are ready. Saving may restart the board.', '开发者模式和定位服务已就绪。写入配对后盒子可能重启。') : hint;
  $('privacy').textContent = text('Local session · Pairing records stay on your devices.', '本机连接 · 配对资料只保存在你的设备上。');
  $('steps').hidden = stopped;
  const steps = zh ? ['连接设备', '准备手机', '写入盒子'] : ['Connect', 'Prepare iPhone', 'Save pairing'];
  const step = ['ready','writing','done','unconfirmed','occupied'].includes(stage) ? 2 : ios || stage === 'trust' ? 1 : 0;
  Array.from($('steps').children).forEach((item, i) => {
    item.hidden = repair && i === 2;
    item.textContent = (i + 1) + '  ' + steps[i];
    item.classList.toggle('active', i <= step);
  });
  $('devices').hidden = !['connect','verified','ready','developer','services'].includes(stage);
  $('board').hidden = !!repair;
  function device(id, count, name, detail) {
    const node = $(id);
    node.querySelector('strong').textContent = name;
    node.querySelector('span').textContent = detail || (count === 1 ? text('USB detected','已检测到 USB') :
      count > 1 ? text('Multiple devices · keep one', '检测到多台，请只保留一台') : text('Waiting for USB…','等待连接…'));
    node.classList.toggle('ok', count === 1);
  }
  const model = board === 'esp32-s3' ? 'ESP32-S3' : board === 'wrover-e' ? 'ESP32-WROVER-E' : 'ESP32';
  device('board', ports, model, board && ('v' + state.version + ' · ' + (paired ? text('Already paired', '已配对') : text('Not paired','未配对'))));
  device('phone', phones, 'iPhone', ios && ('iOS ' + ios));
  const note = stage === 'developer' && state.revealed ? text('Reopen Settings on iPhone to find the switch.', '请重新打开手机「设置」查看开关。') :
    stage === 'connect' && state.windows && phones < 1 ? text('On Windows, check that Apple Devices and its USB driver are installed.', 'Windows 电脑请检查是否已安装「Apple 设备」及其 USB 驱动。') :
    stage === 'connect' && phones < 0 ? text('iPhone USB service unavailable. Check the connection.', '无法使用 iPhone USB 服务，请检查连接。') : '';
  $('note').hidden = !note;
  $('note').textContent = note;
  $('consent').hidden = stage !== 'ready';
  $('restored').parentElement.hidden = paired === false;
  $('restored').nextElementSibling.textContent = text('The previous iPhone is back on real GPS.', '旧手机已恢复真实定位。');
  $('authorize').nextElementSibling.textContent = text('I authorize saving this iPhone’s pairing to the connected board.', '我同意将这台 iPhone 的配对写入当前盒子。');
  function button(id, action, label, enabled=true) {
    const node = $(id);
    node.hidden = !action;
    node.textContent = label || '';
    node.disabled = sending || (busy && action !== 'cancel') || !enabled;
    node.onclick = action ? () => send(action) : null;
  }
  button('exit', end ? null : 'exit', text('Exit', '退出'));
  button('secondary');
  if (busy || stopped) {
    button('primary');
    if (busy && waiting.includes(stage)) button('secondary', 'cancel', text('Cancel setup', '取消本次准备'));
  }
  else if (stage === 'connect') {
    button('primary', 'start', text('Check board', '开始检查盒子'), phones === 1 && ports === 1);
    button('secondary', 'repair', text('Only repair iPhone services', '仅修复重启后的手机服务'), phones === 1);
  } else if (stage === 'verified') button('primary', 'prepare', text('Continue with this board', '确认盒子，准备手机'));
  else if (stage === 'developer') {
    button('primary', 'retry', text('Check again', '重新检查'));
    if (!state.revealed) button('secondary', 'reveal', text('Show missing switch on iPhone', '看不到开关？在手机上显示'));
  } else if (stage === 'ready') {
    button('primary', 'write', text('Save pairing', '写入配对'), $('authorize').checked && (paired === false || $('restored').checked));
    button('secondary', 'reset', text('Cancel', '取消'));
  } else if (end) button('primary', 'exit', text('Finish', '完成'));
  else button('primary', 'reset', text('Start over', '重新开始'));
}

function finish(stage) {
  stopped = true;
  state = {stage};
  render();
}
const headers = {'X-MapinBox': token};
async function poll() {
  if (stopped || sending) return;
  const response = await fetch('/state', {headers, cache:'no-store'});
  if (!response.ok) throw Error();
  const next = await response.json();
  if (stopped || sending || next.revision < state.revision) return;
  if (next.stage !== 'ready' || next.revision !== state.revision) $('authorize').checked = $('restored').checked = false;
  state = next;
  render();
}
async function send(action) {
  if (sending || stopped) return;
  sending = true;
  render();
  try {
    const body = {action, revision:state.revision};
    if (action === 'write') {
      body.authorize = $('authorize').checked;
      if (state.paired !== false) body.restored = $('restored').checked;
    }
    const res = await fetch('/action', {method:'POST', headers:{...headers,'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if (res.ok && action === 'exit') return finish('closed');
    if (!res.ok && res.status !== 409) throw Error();
    sending = false;
    await poll();
  } catch { finish('expired'); }
}
$('lang').onclick = () => { zh = !zh; render(); };
$('authorize').onchange = $('restored').onchange = render;
async function refresh() {
  try { await poll(); } catch { finish('expired'); }
  if (!stopped) setTimeout(refresh, 900);
}
if (token) refresh(); else finish('expired');
