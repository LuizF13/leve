// Tudo que conversa com o Windows passa por aqui.
// Regra do Leve: nada de mexer em sistema. Processos do Windows, serviços,
// drivers e componentes essenciais ficam protegidos e nunca aparecem como ação.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---------- PowerShell ----------
const PS_PREFIX = "$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;";

function runPS(script, { timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(PS_PREFIX + script, 'utf16le').toString('base64');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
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
  if (!out) return [];
  const data = JSON.parse(out);
  return Array.isArray(data) ? data : [data];
}

// Roda um script como administrador. O Windows mostra a janela de confirmação (UAC)
// e o usuário decide. O resultado volta por um arquivo temporário.
async function runPSElevated(script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leve-'));
  const scriptPath = path.join(dir, 'acao.ps1');
  const resultPath = path.join(dir, 'resultado.txt');
  const body = `${PS_PREFIX}\ntry {\n${script}\n'OK' | Out-File -Encoding utf8 '${resultPath}'\n} catch { ('ERRO: ' + $_.Exception.Message) | Out-File -Encoding utf8 '${resultPath}' }`;
  fs.writeFileSync(scriptPath, '\ufeff' + body, 'utf8');
  const launcher = `try { Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','"${scriptPath}"' -ErrorAction Stop; 'LAUNCHED' } catch { 'CANCELADO' }`;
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
  'rtkauduservice64', 'amdrsserv', 'atiesrxx', 'atieclxx'
]);

function isProtectedPath(p) {
  if (!p) return true; // sem caminho visível = processo de sistema / outro usuário
  const low = p.toLowerCase();
  const win = (process.env.SystemRoot || 'C:\\Windows').toLowerCase();
  return low.startsWith(win + '\\') || low.includes('\\windowsapps\\microsoftwindows.') || low.includes('\\systemapps\\');
}

const ESSENTIAL_PROGRAMS = /(visual c\+\+|\.net|microsoft windows desktop runtime|asp\.net|windows sdk|windows software development|directx|webview2|microsoft edge|microsoft update health|windows pc health|driver|chipset|realtek|intel\(r\) management|nvidia (graphics|physx|hd audio|frameview|usbc)|amd (software|chipset)|microsoft gameinput|vulkan runtime|redistributable|runtime)/i;

const PROTECTED_STARTUP = /^(securityhealth|windowsdefender|rtkaudu|ctfmon)/i;

// ---------- Aplicativos abertos ----------
async function listApps(selfPid) {
  const rows = await runPSJson(
    "Get-Process | Select-Object Id, ProcessName, Path, WorkingSet64, MainWindowTitle, Description, Company | ConvertTo-Json -Compress -Depth 2"
  );
  const groups = new Map();
  for (const r of rows) {
    const name = (r.ProcessName || '').toLowerCase();
    if (r.Id === selfPid || PROTECTED_PROCESSES.has(name) || isProtectedPath(r.Path)) continue;
    if (r.Path && r.Path.toLowerCase().includes('\\leve\\')) continue; // o próprio Leve
    const key = r.Path.toLowerCase();
    let g = groups.get(key);
    if (!g) {
      g = { key, path: r.Path, name: r.Description || r.ProcessName, process: r.ProcessName, company: r.Company || '', pids: [], memory: 0, hasWindow: false, title: '' };
      groups.set(key, g);
    }
    g.pids.push(r.Id);
    g.memory += r.WorkingSet64 || 0;
    if (r.MainWindowTitle) { g.hasWindow = true; g.title = g.title || r.MainWindowTitle; }
  }
  return [...groups.values()].sort((a, b) => b.memory - a.memory);
}

async function closeApp(pids) {
  const ids = pids.filter((n) => Number.isInteger(n)).join(',');
  if (!ids) return { ok: true };
  const { out } = await runPS(`$f=0; foreach($i in @(${ids})){ try { Stop-Process -Id $i -Force -ErrorAction Stop } catch { if (Get-Process -Id $i -ErrorAction SilentlyContinue) { $f++ } } }; $f`);
  if (Number(out) > 0) return { ok: false, needsAdmin: true };
  return { ok: true };
}

async function closeAppElevated(pids) {
  const ids = pids.filter((n) => Number.isInteger(n)).join(',');
  await runPSElevated(`foreach($i in @(${ids})){ Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }`);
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
      $res += [pscustomobject]@{ name=$_.Name; command=[string]$_.Value; approved=$s.a; admin=$s.admin; state=(St $s.a $_.Name); kind='reg' }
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
    $res += [pscustomobject]@{ name=$_.Name; command=$cmd; approved=$f.a; admin=$f.admin; state=(St $f.a $_.Name); kind='folder' }
  }
}
$res | ConvertTo-Json -Compress -Depth 2`;
  const rows = await runPSJson(script);
  return rows
    .filter((r) => !PROTECTED_STARTUP.test(r.name))
    .map((r) => {
      const exe = exeFromCommand(r.command);
      let label = prettyName(r.name);
      if (/^(desktop|app|launcher|main|client|start)$/i.test(label) && exe) label = path.basename(exe, path.extname(exe));
      return { ...r, exe, label };
    })
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

function exeFromCommand(cmd) {
  if (!cmd) return '';
  const s = cmd.trim();
  if (s.startsWith('"')) return s.slice(1, s.indexOf('"', 1));
  const m = s.match(/^(.+?\.exe)/i);
  return m ? m[1] : s.split(' ')[0];
}

function prettyName(n) {
  return n
    .replace(/\.lnk$/i, '')
    .replace(/AutoLaunch_[0-9A-F]+$/i, '')
    .replace(/^electron\.app\./i, '')
    .replace(/^com\.[a-z0-9]+\./i, '')
    .replace(/_/g, ' ')
    .trim();
}

async function setStartup(item, enable) {
  const regPath = APPROVED[item.approved];
  if (!regPath) throw new Error('Item de inicialização desconhecido.');
  const bytes = enable ? '[byte[]](2,0,0,0,0,0,0,0,0,0,0,0)' : '[byte[]](@(3,0,0,0) + [BitConverter]::GetBytes([DateTime]::Now.ToFileTime()))';
  const script = `if (-not (Test-Path ${psStr(regPath)})) { New-Item ${psStr(regPath)} -Force | Out-Null }; Set-ItemProperty -Path ${psStr(regPath)} -Name ${psStr(item.name)} -Value ${bytes} -Type Binary -ErrorAction Stop`;
  if (item.admin) {
    await runPSElevated(script);
  } else {
    const { err } = await runPS(script.replace("-ErrorAction Stop", "-ErrorAction Stop; 'ok'"));
    if (err) throw new Error(err);
  }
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
  const rows = await runPSJson(script);
  const seen = new Set();
  const list = [];
  for (const r of rows) {
    const key = (r.DisplayName + '|' + (r.DisplayVersion || '')).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const essential = ESSENTIAL_PROGRAMS.test(r.DisplayName) || /^microsoft corporation$/i.test(r.Publisher || '') && /windows|runtime|update/i.test(r.DisplayName);
    list.push({
      id: r.id,
      name: r.DisplayName,
      publisher: r.Publisher || '',
      version: r.DisplayVersion || '',
      sizeKB: r.EstimatedSize || 0,
      icon: iconFromDisplayIcon(r.DisplayIcon),
      installDate: r.InstallDate || '',
      essential,
      self: /^leve$/i.test(r.DisplayName)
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

module.exports = { listApps, closeApp, closeAppElevated, listStartup, setStartup, listPrograms, uninstallProgram };
