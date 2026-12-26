; PELIX Chromium prototype (CEF 158) — Inno Setup installer script.
; TEMPORARY TEST ARTIFACT, NOT THE FINAL BROWSER. It installs the C# WinForms + CefSharp prototype
; into its own per-user folder and uses its own data directory (%APPDATA%\PELIX-Chromium); it never
; touches the real PELIX installation or %APPDATA%\PELIX.
; Per-user only (PrivilegesRequired=lowest), no autostart entries.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#define MyAppName "PELIX Chromium Prototype"
#define MyAppShortName "PELIX-ChromiumProto"
#define MyAppPublisher "PELIX Dev Team"
#define MyAppExeName "Pelix.ChromiumProto.exe"
#define MyAppId "{{C7D1E4B2-9A3F-4E62-B0D5-3F1A8C6E2B77}"

[Setup]
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#AppVersion}
AppVerName={#MyAppName} {#AppVersion}
AppPublisher={#MyAppPublisher}
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription=PELIX Chromium prototype (CEF 158) Setup
DefaultDirName={localappdata}\Programs\{#MyAppShortName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableReadyPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist\installer
OutputBaseFilename=PELIX-ChromiumPrototype-Setup-{#AppVersion}
SetupIconFile=..\Pelix.ChromiumProto\resources\pelix-icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName} {#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
AllowNoIcons=yes
MinVersion=10.0

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
russian.ProtoTitle=ПРОТОТИП (не финальный PELIX)
russian.ProtoWarning=Это проверочный прототип на CEF 158 (Chromium 158), а НЕ новый PELIX.%n%n• Он не заменяет установленный PELIX и не трогает его данные (%APPDATA%\PELIX).%n• Данные прототипа хранятся отдельно: %APPDATA%\PELIX-Chromium.%n• В прототипе нет оригинального интерфейса и большинства функций PELIX.%n• Chromium sandbox в прототипе ОТКЛЮЧЁН (ограничение CefSharp) — не используйте его для повседневного просмотра сайтов.%n%nПродолжить установку?
english.ProtoWarning=This is a verification prototype on CEF 158 (Chromium 158), NOT the new PELIX.%n%n• It does not replace an installed PELIX and does not touch its data (%APPDATA%\PELIX).%n• Prototype data is kept separately: %APPDATA%\PELIX-Chromium.%n• The prototype lacks the original UI and most PELIX features.%n• Chromium sandbox is DISABLED in the prototype (CefSharp limitation) — do not use it for everyday browsing.%n%nContinue installation?
russian.LaunchApp=Запустить прототип PELIX Chromium
english.LaunchApp=Launch PELIX Chromium prototype
russian.RemoveProtoDataPrompt=Удалить также данные прототипа (%1)?%n%nНастоящий PELIX и его данные не затрагиваются.
english.RemoveProtoDataPrompt=Also delete prototype data (%1)?%n%nThe real PELIX and its data are not affected.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\Pelix.ChromiumProto\bin\Release\net462\win-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Comment: "PELIX Chromium prototype (CEF 158) — test artifact"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; Comment: "PELIX Chromium prototype (CEF 158) — test artifact"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchApp}"; Flags: nowait postinstall skipifsilent

[Code]
function InitializeSetup(): Boolean;
begin
  Result := True;
  if not WizardSilent then
  begin
    if MsgBox(CustomMessage('ProtoWarning'), mbInformation, MB_YESNO or MB_DEFBUTTON2) <> IDYES then
      Result := False;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: string;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    { Only the prototype's own data directory; %APPDATA%\PELIX of the real browser is never touched. }
    DataDir := ExpandConstant('{userappdata}\PELIX-Chromium');
    if (not UninstallSilent) and DirExists(DataDir) then
    begin
      if MsgBox(FmtMessage(CustomMessage('RemoveProtoDataPrompt'), [DataDir]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
    end;
  end;
end;
