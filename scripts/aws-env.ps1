param([switch]$ProjectCredentials)

$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
$localAwsDirectory = Join-Path $projectDirectory '.local\aws-deploy\tools\awscli\Amazon\AWSCLIV2'
$localSamDirectory = Join-Path ([System.IO.Path]::GetTempPath()) 'jdm-sam\PFiles64\Amazon\AWSSAMCLI\bin'

if (Test-Path -LiteralPath (Join-Path $localAwsDirectory 'aws.exe')) {
  $env:PATH = $localAwsDirectory + [System.IO.Path]::PathSeparator + $env:PATH
}
if (Test-Path -LiteralPath (Join-Path $localSamDirectory 'sam.cmd')) {
  $env:PATH = $localSamDirectory + [System.IO.Path]::PathSeparator + $env:PATH
}

$env:AWS_PAGER = ''
$env:AWS_CLI_AUTO_PROMPT = 'off'
$env:SAM_CLI_TELEMETRY = '0'

if ($ProjectCredentials) {
  $projectAwsDirectory = Join-Path $projectDirectory '.local\aws-deploy'
  $env:AWS_CONFIG_FILE = Join-Path $projectAwsDirectory 'config'
  $env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $projectAwsDirectory 'credentials'
  $env:AWS_LOGIN_CACHE_DIRECTORY = Join-Path $projectAwsDirectory 'login-cache'
}

foreach ($deploymentCommand in @('aws', 'sam')) {
  if (-not (Get-Command $deploymentCommand -ErrorAction SilentlyContinue)) {
    throw "Missing $deploymentCommand. See docs/DEPLOY-AWS.md for official installation instructions."
  }
}

Write-Host 'AWS CLI and SAM CLI are available in this PowerShell session.'
