$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$reader = Join-Path $PSScriptRoot 'rg-whatsapp-inbox.mjs'
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) {
    [Console]::Error.WriteLine('Node.js is required to read the RosaGiro WhatsApp inbox.')
    exit 1
}

if ($args -contains '--help') {
    & $node.Source $reader @args
    exit $LASTEXITCODE
}

if (-not $env:LOCALAPPDATA) {
    [Console]::Error.WriteLine('LOCALAPPDATA is unavailable for the current Windows user.')
    exit 1
}

$credentialPath = Join-Path $env:LOCALAPPDATA 'RosaGiro/WhatsApp/reader.dpapi'
if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf)) {
    [Console]::Error.WriteLine('RosaGiro WhatsApp inbox credential is missing from %LOCALAPPDATA%\RosaGiro\WhatsApp\reader.dpapi.')
    exit 1
}

$savedToken = $env:RG_WHATSAPP_READ_TOKEN
$savedOrigin = $env:RG_WHATSAPP_INBOX_ORIGIN
$secretPointer = [IntPtr]::Zero
$secureToken = $null

try {
    try {
        $encryptedToken = (Get-Content -LiteralPath $credentialPath -Raw -Encoding UTF8).Trim()
        $secureToken = ConvertTo-SecureString -String $encryptedToken
        $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
        $env:RG_WHATSAPP_READ_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    } catch {
        [Console]::Error.WriteLine('The RosaGiro WhatsApp inbox credential could not be decrypted by the current Windows user.')
        exit 1
    } finally {
        if ($secretPointer -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
        }
        if ($secureToken) {
            $secureToken.Dispose()
        }
    }

    $env:RG_WHATSAPP_INBOX_ORIGIN = 'https://rosagiro.com.br'
    & $node.Source $reader @args
    exit $LASTEXITCODE
} finally {
    $env:RG_WHATSAPP_READ_TOKEN = $savedToken
    $env:RG_WHATSAPP_INBOX_ORIGIN = $savedOrigin
}
