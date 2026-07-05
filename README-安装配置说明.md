# Kikoeru OSR Link Portable

Kikoeru OSR Link Portable 是一个面向 Kikoeru Windows 版的 sidecar 扩展包。它不修改 `kikoeru-express.exe` 本体，而是在 Kikoeru 前面启动一个本地代理服务：浏览器访问代理端口，代理把页面转发给官方 Kikoeru，同时注入播放器监听脚本，并提供 OSR Link 控制台，用于把 Kikoeru 播放进度同步到 Serial/TCode 设备。

安装后的访问链路：

```text
浏览器 -> OSR Link sidecar, 默认 8888 -> Kikoeru 本体, 默认 8891
```

所以安装后请访问 `http://你的局域网IP:8888`，不要直接访问 `8891`。直接访问 `8891` 只会打开原始 Kikoeru，OSR Link 不会收到播放状态。

## 功能

- 在 Kikoeru 页面播放音频/视频时，自动上报播放状态。
- 自动查找媒体文件同目录下同名 `.funscript`。
- 支持 MultiFunPlayer 风格的多轴脚本匹配。
- 支持 Serial/TCode 输出，适合 OSR / TCode 兼容设备。
- 支持 TCode-0.2 / TCode-0.3。
- 提供 OSR Link 控制台：串口连接、测试按钮、轴设置、脚本可视化、运行状态查看。
- 播放中锁定轴设置，避免播放时误改输出范围。
- 连接和断开时自动回正。

## 目录内容

发布包解压后应包含：

```text
Kikoeru-OSR-Link-Portable/
  mfp-sidecar/
  Install-to-Kikoeru.bat
  点此安装到Kikoeru.bat
  install-to-kikoeru.ps1
  Uninstall-from-Kikoeru.bat
  uninstall-from-kikoeru.ps1
  README-安装配置说明.md
```

其中 `mfp-sidecar/` 已包含 `node.exe`、Node 依赖、前端页面、后端服务和 Serial 输出模块。普通用户不需要再安装 Node.js，也不需要运行 `npm install`。

## 适用版本

当前版本主要按以下 Kikoeru Windows 版结构适配：

- `kikoeru-win-x64-v0.6.14-20260502`
- 目录下存在 `kikoeru-express.exe`
- 目录下存在 `config/config.json`
- 播放页面仍使用网页 `audio` / `video` 元素

其他接近结构的 Kikoeru Windows 版可能也能使用，但如果播放器页面或数据库结构变化较大，脚本匹配或播放监听可能需要额外适配。

## 前置要求

### 必需

- Windows x64，建议 Windows 10 / Windows 11。
- 一个可正常运行的 Kikoeru Windows 版目录。
- PowerShell 5.1 或更高版本。Windows 10/11 通常已自带。
- Chrome、Edge 或其他现代浏览器。
- 可用的 Serial/TCode 外设。
- 外设对应的串口驱动已安装，并能在设备管理器中显示为 `COM` 端口。

### 通常不需要额外安装

- 不需要安装 Node.js：包内已带 `mfp-sidecar/node.exe`。
- 不需要安装 npm 依赖：包内已带 `mfp-sidecar/node_modules`。
- 不需要编译 `serialport`：发布包内已带当前环境使用的依赖。

### 可能需要安装

不同外设使用的 USB 转串口芯片不同。如果系统无法识别 COM 口，需要安装对应驱动，例如：

- CH340 / CH341 驱动。
- CP210x 驱动。
- FTDI 驱动。

驱动请从设备厂商、芯片厂商或外设项目说明获取。安装后重新插拔设备，确认 Windows 设备管理器中能看到类似 `USB-SERIAL CH340 (COM3)` 的端口。

### 端口要求

默认使用两个本机端口：

- `8888`：OSR Link sidecar 对外入口，也是你实际访问的 Kikoeru 页面。
- `8891`：Kikoeru 本体上游端口，只供 sidecar 内部代理使用。

如果端口被占用，可以在安装时使用高级参数修改。

### 防火墙要求

如果只在本机浏览器访问，通常不需要额外配置。

如果要从局域网内其他设备访问 `http://你的IP:8888`，Windows 防火墙可能会弹出允许访问提示。请选择允许专用网络访问，或手动放行 `node.exe` / 对应端口。

## 下载与解压

1. 从 GitHub Release 下载 `Kikoeru-OSR-Link-Portable.zip`。
2. 解压到任意英文或中文路径均可，例如：

   ```text
   G:\Tools\Kikoeru-OSR-Link-Portable
   ```

3. 不要只复制其中几个文件。请保留整个目录结构，尤其是 `mfp-sidecar/`。

## 安装

1. 关闭正在运行的 Kikoeru。
2. 双击 `点此安装到Kikoeru.bat` 或 `Install-to-Kikoeru.bat`。
3. 按提示输入 Kikoeru 根目录。

   Kikoeru 根目录是包含 `kikoeru-express.exe` 和 `config\config.json` 的目录，例如：

   ```text
   G:\kikoeru-win-x64-v0.6.14-20260502\kikoeru-win-x64-v0.6.14-20260502
   ```

4. 安装脚本会自动执行：

   - 复制 `mfp-sidecar/` 到目标 Kikoeru 根目录。
   - 如目标目录已有 `mfp-sidecar`，先备份为 `mfp-sidecar.backup-时间戳`。
   - 备份 `config/config.json` 为 `config.json.backup-时间戳`。
   - 把 Kikoeru 本体监听端口改为 `8891`。
   - 关闭 Kikoeru 的远程访问阻止项，使 sidecar 可以代理访问。
   - 生成 `Start-Kikoeru-OSR-Link.bat`。

5. 安装完成后，到 Kikoeru 根目录双击：

   ```text
   Start-Kikoeru-OSR-Link.bat
   ```

6. 控制台启动后会打印访问地址，例如：

   ```text
   [sidecar] 媒体管理界面: http://192.168.31.117:8888
   [sidecar] OSR Link 控制台: http://192.168.31.117:8888/admin/mfp-link-standalone
   ```

7. 浏览器打开媒体管理界面地址。如果 Kikoeru 开启了账号系统，建议先登录管理员账号，再打开 OSR Link 控制台。

以后请用 `Start-Kikoeru-OSR-Link.bat` 启动，不要再直接运行原来的 Kikoeru 启动 bat。原始 Kikoeru 入口不会注入 OSR Link 播放监听脚本。

## 高级安装

也可以在 PowerShell 中执行：

```powershell
powershell -ExecutionPolicy Bypass -NoProfile -File .\install-to-kikoeru.ps1 -TargetPath "G:\YourKikoeru" -ListenPort 8888 -KikoeruPort 8891 -PublicHost "192.168.31.117"
```

参数说明：

- `-TargetPath`：Kikoeru 根目录。
- `-ListenPort`：sidecar 对外端口，默认 `8888`。
- `-KikoeruPort`：Kikoeru 本体上游端口，默认 `8891`。
- `-PublicHost`：控制台打印的局域网 IP。留空时 sidecar 会自动选择本机局域网 IPv4。
- `-OpenBrowser`：启动时尝试自动打开浏览器。默认不自动打开。

示例：

```powershell
powershell -ExecutionPolicy Bypass -NoProfile -File .\install-to-kikoeru.ps1 -TargetPath "G:\Kikoeru" -ListenPort 8890 -KikoeruPort 8891
```

## 使用 OSR Link

1. 先启动 `Start-Kikoeru-OSR-Link.bat`。
2. 打开媒体管理界面：

   ```text
   http://你的IP:8888
   ```

3. 打开 OSR Link 控制台：

   ```text
   http://你的IP:8888/admin/mfp-link-standalone
   ```

4. 在 OSR Link 控制台中：

   - 点击 `刷新串口`。
   - 选择设备串口，例如 `USB-SERIAL CH340 (COM3)`。
   - 选择 TCode 版本。常用为 `TCode-0.3`。
   - 波特率通常保持 `115200`，但必须与设备固件设置一致。
   - 点击 `保存`。
   - 点击 `连接`。
   - 使用 `L0 低位测试` / `L0 中位测试` / `L0 高位测试` 确认设备会运动。

5. 在 Kikoeru 中播放媒体文件。
6. 如果媒体文件同目录下存在匹配脚本，设备会跟随脚本运动。

## 脚本放置与命名规则

最基本规则：媒体文件与脚本文件放在同一个文件夹，主文件名相同。

示例：

```text
RJ01114241/
  example.wav
  example.funscript
```

也支持 MultiFunPlayer 风格的多轴脚本匹配。常见轴名包括：

```text
L0, L1, L2, R0, R1, R2, V0, V1, A0, A1, A2
```

示例：

```text
example.wav
example.funscript
example.L0.funscript
example.R0.funscript
```

实际匹配结果可以在 OSR Link 控制台的 `脚本可视化` 区域查看。

如果显示 `Media received, but no script matched`，说明播放器状态已收到，但没有解析到可用脚本，通常是目录、文件名或媒体路径解析不匹配。

## 轴设置说明

OSR Link 控制台中的轴设置对应输出前的处理参数：

- `输出`：是否向该轴发送 TCode 命令。
- `最小值` / `最大值`：输出范围限制。
- `缩放`：脚本层缩放比例。
- `平滑`：启用输出平滑，让运动更接近 MultiFunPlayer 的连续感。
- `平滑 ms`：平滑时间，数值越大动作越柔和，但响应越慢。
- `偏移`：对脚本值做整体偏移。
- `反转`：反转脚本方向。
- `自动归位`：无脚本或停止时回到中位。

媒体正在播放时，轴设置会暂时锁定。暂停或停止播放后才能修改，以免播放中误改导致异常输出。

## 波特率说明

波特率是电脑与串口设备之间的通信速度。OSR Link 中的波特率必须与设备固件设置一致。

常见默认值是：

```text
115200
```

波特率越高，理论上单位时间内能发送更多数据，但它不是越高越好。如果电脑端和设备端设置不一致，设备可能完全不响应、乱动或收到乱码。除非设备固件明确要求其他数值，否则建议保持 `115200`。

## 升级

升级到新版 OSR Link Portable：

1. 关闭 `Start-Kikoeru-OSR-Link.bat` 控制台。
2. 解压新版 `Kikoeru-OSR-Link-Portable.zip`。
3. 运行新版安装包中的 `点此安装到Kikoeru.bat`。
4. 输入同一个 Kikoeru 根目录。
5. 安装脚本会把旧的 `mfp-sidecar` 备份成 `mfp-sidecar.backup-时间戳`，再复制新版。

升级一般不会删除 Kikoeru 数据库、媒体库和封面文件。

## 卸载

双击：

```text
Uninstall-from-Kikoeru.bat
```

按提示输入 Kikoeru 根目录。

也可以手动执行：

```powershell
powershell -ExecutionPolicy Bypass -NoProfile -File .\uninstall-from-kikoeru.ps1 -TargetPath "G:\YourKikoeru"
```

卸载脚本会：

- 删除目标目录中的 `mfp-sidecar`。
- 删除 `Start-Kikoeru-OSR-Link.bat` 和旧版 `启动Kikoeru-OSR-Link.bat`。
- 删除旧卸载流程留下的 `mfp-sidecar.removed-*` 残留文件夹。

卸载脚本不会自动回滚 `config/config.json`。如果要完全恢复安装前配置，请手动用备份文件覆盖回去：

```text
config/config.json.backup-时间戳 -> config/config.json
```

## 常见问题

### 为什么不能直接用 Kikoeru 自带的 localhost:8891

`8891` 是 Kikoeru 本体端口，只作为 sidecar 的上游服务。直接访问 `8891` 时，页面不会经过 sidecar 注入，OSR Link 收不到播放状态。

请访问：

```text
http://你的IP:8888
```

### 控制台显示 connected，但播放不动

检查顺序：

1. OSR Link 控制台中 `当前媒体` 是否显示 Kikoeru。
2. `心跳状态` 是否为 ok。
3. `脚本可视化` 是否显示脚本曲线。
4. 媒体文件和 `.funscript` 是否在同一目录且主文件名一致。
5. 串口测试按钮是否能让设备运动。

如果测试按钮能运动，但播放不动，大概率是脚本没有匹配或播放器状态没有上报。

### 页面提示 Serial port is not selected

先点击 `刷新串口`，然后在串口下拉框中选择 COM 端口，点击 `保存`，再点击 `连接`。

如果没有任何 COM 端口，检查设备驱动和 USB 连接。

### 端口被占用

如果 `8888` 或 `8891` 被占用，安装时改端口：

```powershell
powershell -ExecutionPolicy Bypass -NoProfile -File .\install-to-kikoeru.ps1 -TargetPath "G:\YourKikoeru" -ListenPort 8890 -KikoeruPort 8891
```

访问地址也要跟着变成：

```text
http://你的IP:8890
```

### 控制台打印了奇怪的 198.18.x.x 地址

新版已经尽量跳过 `198.18.x.x` 这类代理/虚拟网卡地址。如果仍然识别错误，可以安装时手动指定真实局域网 IP：

```powershell
powershell -ExecutionPolicy Bypass -NoProfile -File .\install-to-kikoeru.ps1 -TargetPath "G:\YourKikoeru" -PublicHost "192.168.31.117"
```

### 浏览器显示旧页面

按 `Ctrl + F5` 强制刷新缓存。

### Windows 阻止 PowerShell 脚本执行

请使用包内 `.bat` 启动安装。`.bat` 已带：

```powershell
-ExecutionPolicy Bypass -NoProfile
```

如果仍被杀毒软件或企业策略阻止，需要在本机安全策略中允许执行，或手动在 PowerShell 中运行安装命令。

## 发布者打包说明

如果你要把当前版本发布到 GitHub Release，推荐这样做：

1. 确认目录结构完整：

   ```text
   Kikoeru-OSR-Link-Portable/
     mfp-sidecar/
     Install-to-Kikoeru.bat
     点此安装到Kikoeru.bat
     install-to-kikoeru.ps1
     Uninstall-from-Kikoeru.bat
     uninstall-from-kikoeru.ps1
     README-安装配置说明.md
   ```

2. 在 `G:\MultiFunPlayerrise` 下重新生成 zip：

   ```powershell
   Compress-Archive -LiteralPath .\Kikoeru-OSR-Link-Portable -DestinationPath .\Kikoeru-OSR-Link-Portable.zip -CompressionLevel Optimal -Force
   ```

3. 在 GitHub 新建仓库，建议仓库包含：

   ```text
   README.md
   LICENSE
   Kikoeru-OSR-Link-Portable/   可选，如果你希望公开源码和包内容
   ```

4. 创建 Release，上传：

   ```text
   Kikoeru-OSR-Link-Portable.zip
   ```

5. Release 说明建议包含：

   - 适配的 Kikoeru 版本。
   - Windows x64 要求。
   - 不需要安装 Node.js。
   - 需要串口设备驱动。
   - 默认访问端口 `8888`，上游 Kikoeru 端口 `8891`。
   - 安装前请关闭 Kikoeru。
   - 安装后请从 `Start-Kikoeru-OSR-Link.bat` 启动。

## 开源许可与致谢

本项目是 Kikoeru Windows 版的 sidecar 扩展，不是 Kikoeru 或 MultiFunPlayer 官方版本。

发布到 GitHub 时建议：

- 在仓库 README 中注明兼容目标为 Kikoeru Windows 版。
- 明确说明本项目不会打包或修改 `kikoeru-express.exe`，只通过 sidecar 代理和注入脚本扩展功能。
- 如果仓库中包含或改写了 Kikoeru 源码片段，建议使用与 Kikoeru 兼容的 GPL-3.0 许可。
- 如果只参考了 MultiFunPlayer 的行为和协议，也建议在致谢中注明参考来源。
- 不要把它描述为官方 Kikoeru 或官方 MultiFunPlayer 发布包。

上游项目：

- Kikoeru / kikoeru-express: https://github.com/Number178/kikoeru-express
- MultiFunPlayer: https://github.com/Yoooi0/MultiFunPlayer
## 免责声明

本项目是对 Kikoeru Windows 版的 sidecar 扩展，不修改官方 `kikoeru-express.exe`。请自行确认外设运动范围、供电和机械结构安全。首次连接设备时建议先断开负载或使用低速/低幅度测试，确认输出方向和范围正确后再正式使用。