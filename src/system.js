// Tudo que conversa com o Windows passa por aqui.
// Regra do Leve: nada de mexer em sistema. Processos do Windows, serviços,
// drivers e componentes essenciais ficam protegidos e nunca aparecem como ação.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---------- PowerShell ----------
const PS_PREFIX = "$ErrorActionPreference='SilentlyContinue';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";

function runPS(script, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(PS_PREFIX + script, 'utf16le').toString('base64');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], { windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { ps.kill(); reject(new Error('O Windows demorou demais para responder.')); }, timeout);
    ps.stdout.on('data', (d) => (out += d.toString('utf8')));
    ps.stderr.on('data', (d) => (err += d.toString('utf8')));
    ps.on('close', () => { clearTimeout(timer); resolve({ out: out.trim(), err: err.trim() }); });
    ps.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

async function runPSJson(script, opts) {
  const { out } = await runPS(script, opts);
  if (!out) return null;
  return JSON.parse(out);
}
const asArray = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

// ---------- Permissão de administrador ----------
let IS_ADMIN = false;
async function detectAdmin() {
  const { out } = await runPS('([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)');
  IS_ADMIN = out.trim() === 'True';
  return IS_ADMIN;
}
const isAdmin = () => IS_ADMIN;

// Ação que precisa de admin. Com o Leve aberto como administrador, roda direto e escondido.
// Sem isso (modo de teste), pede a confirmação do Windows (UAC) só para essa ação.
async function runAdmin(script) {
  if (IS_ADMIN) {
    const { out, err } = await runPS(`try {\n${script}\n'LEVE_OK' } catch { 'LEVE_ERRO: ' + $_.Exception.Message }`);
    if (out.includes('LEVE_OK')) return true;
    throw new Error((out.split('LEVE_ERRO: ')[1] || err || 'Não foi possível concluir.').trim());
  }
  return runPSElevated(script);
}

async function runPSElevated(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leve-'));
  const scriptPath = path.join(dir, 'acao.ps1');
  const resultPath = path.join(dir, 'resultado.txt');
  const body = `${PS_PREFIX}\ntry {\n${script}\n'OK' | Out-File -Encoding utf8 '${resultPath}'\n} catch { ('ERRO: ' + $_.Exception.Message) | Out-File -Encoding utf8 '${resultPath}' }`;
  fs.writeFileSync(scriptPath, '\ufeff' + body, 'utf8');
  const launcher = `try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File','"${scriptPath}"' -ErrorAction Stop; 'LAUNCHED' } catch { 'CANCELADO' }`;
  const { out } = await runPS(launcher, { timeout: 5 * 60000 });
  let result = '';
  try { result = fs.readFileSync(resultPath, 'utf8').replace(/^\ufeff/, '').trim(); } catch { /* sem resultado */ }
  fs.rmSync(dir, { recursive: true, force: true });
  if (out.includes('CANCELADO')) throw new Error('Permissão de administrador negada.');
  if (result.startsWith('ERRO')) throw new Error(result.slice(6));
  if (result !== 'OK') throw new Error('Não foi possível concluir como administrador.');
  return true;
}

const psStr = (s) => "'" + String(s).replace(/'/g, "''") + "'";

// ---------- Nomes de verdade ----------
// O nome do programa vem do próprio .exe (Nome do produto / Descrição), não do nome do arquivo.
const BAD_PRODUCT = /^(unreal engine|electron|node\.?js|chromium|cef|qt|java\(tm\) platform.*|.*operating system|sistema operacional.*|microsoft windows|starter module|launcher|updater|bootstrapper|stub|setup|application|app)$/i;
const clean = (s) => String(s || '').replace(/[®™]|\((r|tm)\)/gi, '').replace(/\s+/g, ' ').trim();

function prettyFile(file) {
  let base = path.basename(file || '', path.extname(file || ''));
  let prev;
  do { prev = base; base = base.replace(/[-_ ](win64|win32|x64|x86|shipping|eac|eos|v?\d+(\.\d+)*)$/i, ''); } while (base !== prev);
  return base.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
}

// Deixa nomes legíveis: "EpicGamesLauncher" → "Epic Games Launcher", "WhatsApp.Root" → "WhatsApp".
function polish(name) {
  let n = clean(name);
  if (/^[\w-]+(\.[\w-]+)+$/.test(n)) n = n.split('.')[0];
  // Só separa quando são 3 ou mais palavras grudadas; marcas como "CurseForge" ficam como estão.
  const humps = (n.match(/[a-z0-9][A-Z]|[A-Z][A-Z][a-z]/g) || []).length;
  if (!/\s/.test(n) && humps >= 2) {
    n = n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  }
  return n.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function appName(info, file) {
  const prod = clean(info && info.product);
  const desc = clean(info && info.desc);
  if (prod && !BAD_PRODUCT.test(prod)) return polish(prod);
  if (desc && !BAD_PRODUCT.test(desc)) return polish(desc);
  return polish(prettyFile(file));
}

// Empresa: some quando é genérica ("Node.js") ou parece endereço ("com.cloudflare").
function companyName(info) {
  const c = clean(info && info.company);
  if (!c || BAD_PRODUCT.test(c) || /^[\w-]+(\.[\w-]+)+$/.test(c)) return '';
  return c;
}

// ---------- Proteções ----------
const PROTECTED_PROCESSES = new Set([
  'system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso',
  'svchost', 'dwm', 'explorer', 'fontdrvhost', 'sihost', 'ctfmon', 'runtimebroker', 'searchhost',
  'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'applicationframehost', 'audiodg',
  'conhost', 'spoolsv', 'memory compression', 'msmpeng', 'nissrv', 'securityhealthservice',
  'securityhealthsystray', 'smartscreen', 'taskhostw', 'dllhost', 'wudfhost', 'lockapp', 'widgets',
  'searchindexer', 'searchprotocolhost', 'searchfilterhost', 'wmiprvse', 'dashost', 'useroobebroker',
  'systemsettings', 'gamebarpresencewriter', 'phoneexperiencehost', 'crossdeviceresume', 'mpdefendercoreservice',
  'powershell', 'pwsh', 'cmd', 'windowsterminal', 'openconsole', 'vgc', 'vgtray', 'nvcontainer', 'nvdisplay.container',
  'rtkauduservice64', 'amdrsserv', 'atiesrxx', 'atieclxx', 'msedgewebview2', 'gameinputredistservice', 'xboxservice',
  'gameinputrawinputproxy', 'gamebarftserver', 'easyanticheat', 'easyanticheat_eos', 'beservice'
]);

function isProtectedPath(p) {
  if (!p) return true; // sem caminho visível = processo de sistema ou de outro usuário
  const low = p.toLowerCase();
  const win = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();
  return low.startsWith(win + '\\') || low.includes('\\windowsapps\\microsoftwindows.') || low.includes('\\systemapps\\');
}

const isWindowsComponent = (info) => /windows \(r\)|microsoft/i.test((info && info.company) || '') && /windows/i.test((info && info.product) || '');

const ESSENTIAL_PROGRAMS = /(visual c\+\+|\.net|microsoft windows desktop runtime|asp\.net|windows sdk|windows software development|directx|webview2|microsoft edge|microsoft update health|windows pc health|driver|chipset|realtek|intel\(r\) management|nvidia (graphics|physx|hd audio|frameview|usbc)|amd (software|chipset)|microsoft gameinput|vulkan runtime|redistributable|runtime)/i;

const PROTECTED_STARTUP = /^(securityhealth|windowsdefender|rtkaudu|ctfmon)/i;

// ---------- Aplicativos abertos ----------
// Lê os processos, as informações de cada .exe e as janelas visíveis de verdade.
const WINDOW_SCAN = `
if (-not ('LeveWin' -as [type])) {
Add-Type -TypeDefinition @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class LeveWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
  public static string Scan() {
    var sb = new StringBuilder();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0 || GetWindow(h, 4) != IntPtr.Zero) return true;
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      sb.Append(pid).Append(IsIconic(h) ? ":m;" : ":v;");
      return true; }, IntPtr.Zero);
    return sb.ToString();
  }
}
"@
}`;

async function listApps(selfPid) {
  const data = await runPSJson(`${WINDOW_SCAN}
$w = [LeveWin]::Scan()
$procs = @(Get-Process | Where-Object { $_.SessionId -ne 0 } | ForEach-Object { [pscustomobject]@{ id=$_.Id; name=$_.ProcessName; path=$_.Path; mem=$_.WorkingSet64 } })
$info = @{}
foreach ($p in ($procs | Where-Object { $_.path } | ForEach-Object { $_.path } | Sort-Object -Unique)) {
  try { $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($p); $info[$p] = @{ product=$v.ProductName; desc=$v.FileDescription; company=$v.CompanyName } } catch {}
}
@{ procs=$procs; info=$info; windows=$w } | ConvertTo-Json -Depth 4 -Compress`);
  if (!data) return [];

  const win = new Map();
  for (const part of String(data.windows || '').split(';')) {
    const [pid, kind] = part.split(':');
    if (!pid) continue;
    const prev = win.get(Number(pid));
    if (prev !== 'v') win.set(Number(pid), kind); // janela normal vence minimizada
  }

  const info = data.info || {};
  const groups = new Map();
  for (const p of asArray(data.procs)) {
    const name = (p.name || '').toLowerCase();
    if (p.id === selfPid || PROTECTED_PROCESSES.has(name) || isProtectedPath(p.path)) continue;
    const meta = info[p.path] || {};
    if (isWindowsComponent(meta) || /\\leve\\|\\programs\\leve\\/i.test(p.path)) continue;
    const label = appName(meta, p.path);
    const company = companyName(meta);
    const goodProduct = clean(meta.product) && !BAD_PRODUCT.test(clean(meta.product));
    const key = goodProduct ? `${company}|${label}`.toLowerCase() : p.path.toLowerCase();
    let g = groups.get(key);
    if (!g) {
      g = { key, name: label, company, path: p.path, pids: [], memory: 0, windows: 0, minimized: 0, topMem: 0, exes: new Set() };
      groups.set(key, g);
    }
    g.pids.push(p.id);
    g.memory += p.mem || 0;
    g.exes.add(path.basename(p.path));
    const w = win.get(p.id);
    if (w === 'v') g.windows++;
    if (w === 'm') g.minimized++;
    // O ícone vem do processo com janela, ou do que usa mais memória.
    const score = (w === 'v' ? 4e12 : w === 'm' ? 2e12 : 0) + (p.mem || 0);
    if (score > g.topMem) { g.topMem = score; g.path = p.path; }
  }

  return [...groups.values()]
    .map((g) => ({
      key: g.key,
      name: g.name,
      company: g.company,
      path: g.path,
      pids: g.pids,
      memory: g.memory,
      state: g.windows ? 'open' : g.minimized ? 'minimized' : 'background',
      exe: [...g.exes][0]
    }))
    .sort((a, b) => b.memory - a.memory);
}

async function closeApp(pids) {
  const ids = pids.filter((n) => Number.isInteger(n)).join(',');
  if (!ids) return { ok: true };
  const { out } = await runPS(`$f=0; foreach($i in @(${ids})){ try { Stop-Process -Id $i -Force -ErrorAction Stop } catch { if (Get-Process -Id $i -ErrorAction SilentlyContinue) { $f++ } } }; $f`);
  if (Number(out) > 0) {
    if (IS_ADMIN) return { ok: false, error: 'O Windows não deixou fechar esse programa.' };
    return { ok: false, needsAdmin: true };
  }
  return { ok: true };
}

async function closeAppElevated(pids) {
  const ids = pids.filter((n) => Number.isInteger(n)).join(',');
  await runAdmin(`foreach($i in @(${ids})){ Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }`);
  return { ok: true };
}

// ---------- Inicialização ----------
const APPROVED = {
  HKCU_RUN: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
  HKLM_RUN: 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run',
  HKLM_RUN32: 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32',
  HKCU_FOLDER: 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder',
  HKLM_FOLDER: 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder'
};
const RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const UWP_BASE = 'HKCU:\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData';

async function listStartup() {
  const script = `
$src = @(
  @{ k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; a='HKCU_RUN'; admin=$false },
  @{ k='HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; a='HKLM_RUN'; admin=$true },
  @{ k='HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; a='HKLM_RUN32'; admin=$true }
)
$appr = @{
  HKCU_RUN='${APPROVED.HKCU_RUN}'; HKLM_RUN='${APPROVED.HKLM_RUN}'; HKLM_RUN32='${APPROVED.HKLM_RUN32}';
  HKCU_FOLDER='${APPROVED.HKCU_FOLDER}'; HKLM_FOLDER='${APPROVED.HKLM_FOLDER}'
}
function St($a,$n){ $v = (Get-ItemProperty -Path $appr[$a] -Name $n -ErrorAction SilentlyContinue).$n; if ($v -and ($v[0] -band 1)) { 'off' } else { 'on' } }
$res = @()
foreach ($s in $src) {
  if (Test-Path $s.k) {
    (Get-ItemProperty $s.k).PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object {
      $res += [pscustomobject]@{ name=$_.Name; command=[string]$_.Value; approved=$s.a; admin=$s.admin; state=(St $s.a $_.Name); kind='reg'; key='' }
    }
  }
}
$folders = @(
  @{ p=[Environment]::GetFolderPath('Startup'); a='HKCU_FOLDER'; admin=$false },
  @{ p=[Environment]::GetFolderPath('CommonStartup'); a='HKLM_FOLDER'; admin=$true }
)
$sh = New-Object -ComObject WScript.Shell
foreach ($f in $folders) {
  Get-ChildItem $f.p -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object {
    $cmd = $_.FullName; if ($_.Extension -eq '.lnk') { $cmd = $sh.CreateShortcut($_.FullName).TargetPath }
    $res += [pscustomobject]@{ name=$_.Name; command=$cmd; approved=$f.a; admin=$f.admin; state=(St $f.a $_.Name); kind='folder'; key='' }
  }
}
# Apps da Microsoft Store que abrem sozinhos (mesma lista do Gerenciador de Tarefas)
$base = '${UWP_BASE}'
if (Test-Path $base) {
  $pkgs = @{}; Get-AppxPackage -ErrorAction SilentlyContinue | ForEach-Object { $pkgs[$_.PackageFamilyName] = $_ }
  Get-ChildItem $base -ErrorAction SilentlyContinue | ForEach-Object {
    $fam = $_.PSChildName; $pkg = $pkgs[$fam]
    Get-ChildItem $_.PSPath -ErrorAction SilentlyContinue | ForEach-Object {
      $state = (Get-ItemProperty $_.PSPath -Name State -ErrorAction SilentlyContinue).State
      if ($null -ne $state -and $pkg) {
        $exe = ''; $logo = ''
        try {
          [xml]$m = Get-Content (Join-Path $pkg.InstallLocation 'AppxManifest.xml') -Raw
          $app = @($m.Package.Applications.Application)[0]
          if ($app.Executable) { $exe = Join-Path $pkg.InstallLocation $app.Executable }
          $l = $m.Package.Properties.Logo
          if ($l) { $dir = Join-Path $pkg.InstallLocation (Split-Path $l); $bn = [IO.Path]::GetFileNameWithoutExtension($l)
            $f = Get-ChildItem $dir -Filter "$bn*.png" -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 1; if ($f) { $logo = $f.FullName } }
        } catch {}
        $s = if ($state -eq 2 -or $state -eq 4) { 'on' } else { 'off' }
        $res += [pscustomobject]@{ name=$pkg.Name; command=$exe; approved=''; admin=$false; state=$s; kind='uwp'; key=$_.PSPath.Replace('Microsoft.PowerShell.Core\\Registry::HKEY_CURRENT_USER','HKCU:'); locked=($state -eq 3 -or $state -eq 4 -or $state -eq 5); logo=$logo }
      }
    }
  }
}
$exes = $res | ForEach-Object { $c = [string]$_.command; if ($c.StartsWith('"')) { $c.Split('"')[1] } elseif ($c -match '^(.+?\\.exe)') { $matches[1] } else { $c } } | Where-Object { $_ } | Sort-Object -Unique
$info = @{}
foreach ($e in $exes) { if (Test-Path -LiteralPath $e) { try { $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($e); $info[$e.ToLower()] = @{ product=$v.ProductName; desc=$v.FileDescription; company=$v.CompanyName } } catch {} } }
$running = @(Get-Process | Where-Object { $_.Path } | ForEach-Object { $_.Path.ToLower() } | Sort-Object -Unique)
@{ items=$res; info=$info; running=$running } | ConvertTo-Json -Depth 4 -Compress`;
  const data = await runPSJson(script, { timeout: 90000 });
  if (!data) return [];
  const added = readAdded();
  const running = new Set(asArray(data.running));
  const info = data.info || {};
  return asArray(data.items)
    .filter((r) => !PROTECTED_STARTUP.test(r.name))
    .map((r) => {
      const exe = exeFromCommand(r.command);
      const meta = info[exe.toLowerCase()] || {};
      let label = clean(meta.product) || clean(meta.desc) ? appName(meta, exe) : polish(prettyName(r.name));
      if (r.kind === 'uwp' && !(clean(meta.product) || clean(meta.desc))) label = polish(prettyName(r.name.split('.').pop()));
      if (/^(desktop|app|launcher|main|client|start)$/i.test(label) && exe) label = polish(prettyFile(exe));
      const inStore = /\\windowsapps\\/i.test(exe); // pasta protegida: existe mesmo sem dar para ler
      return {
        ...r,
        exe,
        label,
        company: companyName(meta),
        running: exe ? running.has(exe.toLowerCase()) : false,
        exists: exe ? inStore || fs.existsSync(exe) : false,
        addedByLeve: r.approved === 'HKCU_RUN' && added.includes(r.name),
        locked: !!r.locked
      };
    })
    .sort((a, b) => (a.state === b.state ? a.label.localeCompare(b.label, 'pt-BR') : a.state === 'on' ? -1 : 1));
}

function exeFromCommand(cmd) {
  if (!cmd) return '';
  const s = cmd.trim();
  if (s.startsWith('"')) return s.slice(1, s.indexOf('"', 1));
  const m = s.match(/^(.+?\.exe)/i);
  return m ? m[1] : s.split(' ')[0];
}

function prettyName(n) {
  return String(n || '')
    .replace(/\.lnk$/i, '')
    .replace(/AutoLaunch_[0-9A-F]+$/i, '')
    .replace(/^electron\.app\./i, '')
    .replace(/^com\.[a-z0-9]+\./i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}

async function setStartup(item, enable) {
  if (item.kind === 'uwp') {
    if (!String(item.key || '').startsWith(UWP_BASE + '\\')) throw new Error('Item de inicialização desconhecido.');
    if (item.locked) throw new Error('Esse item é controlado pela empresa ou pelo Windows.');
    const { out, err } = await runPS(`try { Set-ItemProperty -LiteralPath ${psStr(item.key)} -Name State -Value ${enable ? 2 : 1} -Type DWord -ErrorAction Stop; if ((Get-ItemProperty -LiteralPath ${psStr(item.key)} -Name State).State -ne ${enable ? 2 : 1}) { throw 'O Windows não salvou a mudança.' }; 'LEVE_OK' } catch { 'LEVE_ERRO: ' + $_.Exception.Message }`);
    if (!out.includes('LEVE_OK')) throw new Error((out.split('LEVE_ERRO: ')[1] || err || 'Não foi possível mudar.').trim());
    return { ok: true };
  }
  const regPath = APPROVED[item.approved];
  if (!regPath) throw new Error('Item de inicialização desconhecido.');
  // Mesmo formato do Gerenciador de Tarefas: 02 = liga, 03 + data = desliga. Depois lê de volta para confirmar.
  const bytes = enable ? '[byte[]](2,0,0,0,0,0,0,0,0,0,0,0)' : '[byte[]](@(3,0,0,0) + [BitConverter]::GetBytes([DateTime]::Now.ToFileTime()))';
  const script = `
$p = ${psStr(regPath)}; $n = ${psStr(item.name)}
if (-not (Test-Path -LiteralPath $p)) { New-Item -Path $p -Force -ErrorAction Stop | Out-Null }
$b = ${bytes}
Set-ItemProperty -LiteralPath $p -Name $n -Value $b -Type Binary -ErrorAction Stop
$v = (Get-ItemProperty -LiteralPath $p -Name $n -ErrorAction Stop).$n
if ((($v[0] -band 1) -eq 1) -ne ${enable ? '$false' : '$true'}) { throw 'O Windows não salvou a mudança.' }`;
  if (item.admin) {
    await runAdmin(script);
  } else {
    const { out, err } = await runPS(`try {\n${script}\n'LEVE_OK' } catch { 'LEVE_ERRO: ' + $_.Exception.Message }`);
    if (!out.includes('LEVE_OK')) throw new Error((out.split('LEVE_ERRO: ')[1] || err || 'Não foi possível mudar.').trim());
  }
  return { ok: true };
}

// Programas que o usuário colocou na inicialização pelo Leve (só esses podem ser removidos da lista).
let addedFile = null;
function setDataDir(dir) { addedFile = path.join(dir, 'inicializacao-adicionados.json'); }
function readAdded() { try { return JSON.parse(fs.readFileSync(addedFile, 'utf8')); } catch { return []; } }
function writeAdded(list) { try { fs.mkdirSync(path.dirname(addedFile), { recursive: true }); fs.writeFileSync(addedFile, JSON.stringify(list)); } catch { /* sem gravação */ } }

async function addStartup(exePath) {
  if (!/\.exe$/i.test(exePath) || !fs.existsSync(exePath)) throw new Error('Escolha um programa (.exe).');
  const { out } = await runPS(`$v=[Diagnostics.FileVersionInfo]::GetVersionInfo(${psStr(exePath)}); @{ product=$v.ProductName; desc=$v.FileDescription; company=$v.CompanyName } | ConvertTo-Json -Compress`);
  let meta = {};
  try { meta = JSON.parse(out); } catch { /* sem info */ }
  const name = appName(meta, exePath).replace(/[\\/]/g, ' ') || prettyFile(exePath);
  const value = `"${exePath}"`;
  const r = await runPS(`Set-ItemProperty -Path ${psStr(RUN_KEY)} -Name ${psStr(name)} -Value ${psStr(value)} -ErrorAction Stop; Set-ItemProperty -Path ${psStr(APPROVED.HKCU_RUN)} -Name ${psStr(name)} -Value ([byte[]](2,0,0,0,0,0,0,0,0,0,0,0)) -Type Binary -ErrorAction SilentlyContinue; 'ok'`);
  if (!r.out.includes('ok')) throw new Error(r.err || 'Não foi possível adicionar.');
  const list = readAdded();
  if (!list.includes(name)) { list.push(name); writeAdded(list); }
  return { ok: true, name };
}

async function removeStartup(item) {
  const list = readAdded();
  if (item.approved !== 'HKCU_RUN' || !list.includes(item.name)) throw new Error('Só dá para remover o que foi adicionado pelo Leve.');
  const r = await runPS(`Remove-ItemProperty -Path ${psStr(RUN_KEY)} -Name ${psStr(item.name)} -ErrorAction Stop; Remove-ItemProperty -Path ${psStr(APPROVED.HKCU_RUN)} -Name ${psStr(item.name)} -ErrorAction SilentlyContinue; 'ok'`);
  if (!r.out.includes('ok')) throw new Error(r.err || 'Não foi possível remover.');
  writeAdded(list.filter((n) => n !== item.name));
  return { ok: true };
}

// ---------- Desinstalar ----------
async function listPrograms() {
  const script = `
$keys = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
Get-ItemProperty $keys -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -and $_.UninstallString -and $_.SystemComponent -ne 1 -and -not $_.ParentKeyName -and $_.ReleaseType -notmatch 'Update|Hotfix' } |
  Select-Object @{n='id';e={$_.PSPath}}, DisplayName, Publisher, DisplayVersion, EstimatedSize, DisplayIcon, UninstallString, InstallDate |
  ConvertTo-Json -Compress -Depth 2`;
  const rows = asArray(await runPSJson(script));
  const seen = new Set();
  const list = [];
  for (const r of rows) {
    const key = (r.DisplayName + '|' + (r.DisplayVersion || '')).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const essential = ESSENTIAL_PROGRAMS.test(r.DisplayName) || (/^microsoft corporation$/i.test(r.Publisher || '') && /windows|runtime|update/i.test(r.DisplayName));
    list.push({
      id: r.id,
      name: r.DisplayName,
      publisher: r.Publisher || '',
      version: r.DisplayVersion || '',
      sizeKB: r.EstimatedSize || 0,
      icon: iconFromDisplayIcon(r.DisplayIcon),
      installDate: r.InstallDate || '',
      essential
    });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function iconFromDisplayIcon(v) {
  if (!v) return '';
  return v.replace(/"/g, '').replace(/,-?\d+$/, '').trim();
}

// Abre o desinstalador oficial do próprio programa. Quem conduz é o usuário.
async function uninstallProgram(id) {
  // Lê de novo do registro: o comando nunca vem da interface.
  const { out } = await runPS(`(Get-ItemProperty -LiteralPath ${psStr(id)}).UninstallString`);
  const cmd = out.trim();
  if (!cmd) throw new Error('Não achei o desinstalador desse programa.');
  const name = (await runPS(`(Get-ItemProperty -LiteralPath ${psStr(id)}).DisplayName`)).out.trim();
  if (ESSENTIAL_PROGRAMS.test(name)) throw new Error('Esse programa é essencial e fica protegido.');

  let file;
  let args = '';
  const msi = cmd.match(/msiexec(\.exe)?\s+\/[IX]\s*(\{[0-9A-F-]+\})/i);
  if (msi) {
    file = 'msiexec.exe';
    args = `/x ${msi[2]}`;
  } else if (cmd.startsWith('"')) {
    const end = cmd.indexOf('"', 1);
    file = cmd.slice(1, end);
    args = cmd.slice(end + 1).trim();
  } else {
    const m = cmd.match(/^(.+?\.exe)\s*(.*)$/i);
    file = m ? m[1] : cmd;
    args = m ? m[2] : '';
  }
  const argPart = args ? ` -ArgumentList ${psStr(args)}` : '';
  const { out: res } = await runPS(`try { Start-Process -FilePath ${psStr(file)}${argPart} -ErrorAction Stop; 'ok' } catch { 'erro: ' + $_.Exception.Message }`);
  if (!res.startsWith('ok')) throw new Error(/cancel/i.test(res) ? 'Desinstalação cancelada.' : 'Não consegui abrir o desinstalador.');
  return { ok: true };
}

// Desinstala sem perguntas (apps da família, que têm desinstalador silencioso) e espera terminar.
async function uninstallQuiet(id) {
  const { out } = await runPS(`(Get-ItemProperty -LiteralPath ${psStr(id)}).QuietUninstallString`);
  const cmd = out.trim();
  if (!cmd) return false; // sem modo silencioso: quem chamou abre o desinstalador normal
  const name = (await runPS(`(Get-ItemProperty -LiteralPath ${psStr(id)}).DisplayName`)).out.trim();
  if (ESSENTIAL_PROGRAMS.test(name)) throw new Error('Esse programa é essencial e fica protegido.');
  let file;
  let args = '';
  if (cmd.startsWith('"')) { const end = cmd.indexOf('"', 1); file = cmd.slice(1, end); args = cmd.slice(end + 1).trim(); }
  else { const m = cmd.match(/^(.+?\.exe)\s*(.*)$/i); file = m ? m[1] : cmd; args = m ? m[2] : ''; }
  const argPart = args ? ` -ArgumentList ${psStr(args)}` : '';
  const { out: res } = await runPS(`try { Start-Process -FilePath ${psStr(file)}${argPart} -Wait -ErrorAction Stop; 'ok' } catch { 'erro: ' + $_.Exception.Message }`, { timeout: 5 * 60000 });
  if (!res.startsWith('ok')) throw new Error('Não consegui desinstalar.');
  return true;
}

// ---------- Personalização: cursor do mouse e papel de parede ----------
// Ordem das partes do cursor num "esquema" do Windows.
const CURSOR_PARTS = ['Arrow', 'Help', 'AppStarting', 'Wait', 'Crosshair', 'IBeam', 'NWPen', 'No', 'SizeNS', 'SizeWE', 'SizeNWSE', 'SizeNESW', 'SizeAll', 'UpArrow', 'Hand', 'Pin', 'Person'];
const CURSOR_KEY = 'HKCU:\\Control Panel\\Cursors';
const SPI_ADD = `Add-Type -Namespace LeveP -Name Spi -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool SystemParametersInfo(uint a, uint b, string c, uint d);'`;

// Esquemas de cursor que vêm com o Windows (e os que o usuário salvou), com os arquivos de cada parte.
async function listCursorSchemes() {
  const script = `
$out = @()
foreach ($k in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Control Panel\\Cursors\\Schemes', 'HKCU:\\Control Panel\\Cursors\\Schemes') {
  $item = Get-Item -LiteralPath $k -ErrorAction SilentlyContinue
  if (-not $item) { continue }
  foreach ($n in $item.Property) { $out += [pscustomobject]@{ name = $n; files = [Environment]::ExpandEnvironmentVariables([string]$item.GetValue($n)) } }
}
$cur = (Get-ItemProperty -LiteralPath '${CURSOR_KEY}').'(default)'
[pscustomobject]@{ current = $cur; arrow = [Environment]::ExpandEnvironmentVariables([string](Get-ItemProperty -LiteralPath '${CURSOR_KEY}').Arrow); schemes = $out } | ConvertTo-Json -Compress -Depth 4`;
  const r = await runPSJson(script);
  const schemes = asArray(r && r.schemes).map((x) => ({ name: String(x.name).replace(/\)$/, '').replace(/XL$/, 'XL'), key: x.name, arrow: String(x.files || '').split(',')[0] || '' }));
  return { current: (r && r.current) || '', arrow: (r && r.arrow) || '', schemes };
}
// Foto do cursor atual (todas as partes), para dar para voltar depois.
async function readCursorState() {
  const r = await runPSJson(`$p = Get-ItemProperty -LiteralPath '${CURSOR_KEY}'; $o = @{ '(default)' = $p.'(default)' }; foreach ($n in '${CURSOR_PARTS.join("','")}') { $o[$n] = $p.$n }; $o | ConvertTo-Json -Compress`);
  return r || {};
}
async function writeCursorState(state) {
  const sets = Object.entries(state || {}).filter(([k]) => k === '(default)' || CURSOR_PARTS.includes(k))
    .map(([k, v]) => `Set-ItemProperty -LiteralPath '${CURSOR_KEY}' -Name ${psStr(k)} -Value ${psStr(v == null ? '' : v)}`).join('; ');
  const { out } = await runPS(`try { ${sets}; ${SPI_ADD}; [LeveP.Spi]::SystemParametersInfo(0x57, 0, $null, 3) | Out-Null; 'ok' } catch { 'erro' }`);
  if (!out.includes('ok')) throw new Error('O Windows não aceitou a troca do cursor.');
  return true;
}
// Aplica um esquema pelo nome (os arquivos vêm do registro, nunca da tela).
async function applyCursorScheme(key) {
  const { schemes } = await listCursorSchemes();
  const r = await runPSJson(`$v = $null; foreach ($k in 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Control Panel\\Cursors\\Schemes', 'HKCU:\\Control Panel\\Cursors\\Schemes') { $i = Get-Item -LiteralPath $k -ErrorAction SilentlyContinue; if ($i -and ($i.Property -contains ${psStr(key)})) { $v = [string]$i.GetValue(${psStr(key)}) } }; [pscustomobject]@{ v = $v } | ConvertTo-Json -Compress`);
  if (!schemes.some((x) => x.key === key) || !r || !r.v) throw new Error('Esse estilo de cursor não existe neste PC.');
  const files = String(r.v).split(',');
  const state = { '(default)': key };
  CURSOR_PARTS.forEach((p, i) => { state[p] = files[i] || ''; });
  return writeCursorState(state);
}

// Papel de parede atual e troca.
async function getWallpaper() {
  const { out } = await runPS(`(Get-ItemProperty -LiteralPath 'HKCU:\\Control Panel\\Desktop').WallPaper`);
  return out.trim();
}
async function setWallpaper(file) {
  if (!file || !fs.existsSync(file)) throw new Error('Imagem não encontrada.');
  const { out } = await runPS(`try { ${SPI_ADD}; if ([LeveP.Spi]::SystemParametersInfo(0x14, 0, ${psStr(file)}, 3)) { 'ok' } else { 'erro' } } catch { 'erro' }`);
  if (!out.includes('ok')) throw new Error('O Windows não aceitou o papel de parede.');
  return true;
}

// ---------- Abrir apps pelo launcher ----------
// Usa a lista de apps do menu Iniciar (serve para .exe e para apps da Microsoft Store).
async function listStartApps() {
  return asArray(await runPSJson('Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress'))
    .filter((a) => a && a.Name && a.AppID)
    .map((a) => ({ name: a.Name, appId: a.AppID }));
}

// Abre pelo Explorer: o app abre como usuário normal, não como administrador (igual clicar no ícone).
async function launchStartApp(appId) {
  if (!appId || /["\r\n]/.test(appId)) throw new Error('App inválido.');
  const { out } = await runPS(`try { Start-Process -FilePath 'explorer.exe' -ArgumentList ${psStr('shell:AppsFolder\\' + appId)} -ErrorAction Stop; 'ok' } catch { 'erro' }`);
  if (!out.includes('ok')) throw new Error('Não consegui abrir o app.');
  return true;
}

// Atalho na área de trabalho que abre o app (sem passar pelo Leve).
async function createDesktopShortcut(name, appId) {
  const safe = String(name).replace(/[\\/:*?"<>|]/g, ' ').trim() || 'App';
  const isPath = /^[a-z]:\\.+\.exe$/i.test(appId);
  const script = `
$desk = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desk ${psStr(safe + '.lnk')}
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
${isPath
    ? `$s.TargetPath = ${psStr(appId)}; $s.WorkingDirectory = ${psStr(path.dirname(appId))}; $s.IconLocation = ${psStr(appId + ',0')}`
    : `$s.TargetPath = 'explorer.exe'; $s.Arguments = ${psStr('shell:AppsFolder\\' + appId)}`}
$s.Save(); $lnk`;
  const { out } = await runPS(script);
  if (!/\.lnk$/i.test(out.trim())) throw new Error('Não consegui criar o atalho.');
  return out.trim();
}

// ---------- Abrir o Leve com o Windows ----------
// O Leve roda como administrador, e o Windows ignora apps de admin na chave Run.
// Por isso usa uma tarefa agendada "ao entrar no Windows" com privilégio mais alto. Vem desligado.
const TASK = 'Leve - abrir com o Windows';
async function getAutoStart() {
  const { out } = await runPS(`if (Get-ScheduledTask -TaskName ${psStr(TASK)} -ErrorAction SilentlyContinue) { 'sim' } else { 'nao' }`);
  return out.trim() === 'sim';
}
async function setAutoStart(enable, exePath, args) {
  if (enable) {
    const argLine = args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
    await runAdmin(`
$a = New-ScheduledTaskAction -Execute ${psStr(exePath)} -Argument ${psStr(argLine || '--autostart')}
$t = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
$p = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Highest
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0
Register-ScheduledTask -TaskName ${psStr(TASK)} -Action $a -Trigger $t -Principal $p -Settings $s -Force -ErrorAction Stop | Out-Null`);
  } else {
    await runAdmin(`Unregister-ScheduledTask -TaskName ${psStr(TASK)} -Confirm:$false -ErrorAction SilentlyContinue`);
  }
  return getAutoStart();
}

// Abre um programa pedindo permissão de administrador (usado para reabrir o Leve como admin).
async function startElevated(file, args, cwd) {
  const argPart = args.length ? ` -ArgumentList ${args.map(psStr).join(',')}` : '';
  const { out } = await runPS(`try { Start-Process -FilePath ${psStr(file)}${argPart} -WorkingDirectory ${psStr(cwd)} -Verb RunAs -ErrorAction Stop; 'ok' } catch { 'cancelado' }`, { timeout: 5 * 60000 });
  return out.includes('ok');
}

module.exports = {
  detectAdmin, isAdmin, setDataDir, startElevated, getAutoStart, setAutoStart,
  listStartApps, launchStartApp, createDesktopShortcut,
  listApps, closeApp, closeAppElevated,
  listStartup, setStartup, addStartup, removeStartup,
  listPrograms, uninstallProgram, uninstallQuiet,
  listCursorSchemes, readCursorState, writeCursorState, applyCursorScheme, getWallpaper, setWallpaper
};
