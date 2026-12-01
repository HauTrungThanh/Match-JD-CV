param(
  [string]$Profile = 'jdmatch-deploy',
  [string]$Region = 'ap-southeast-1',
  [string]$StackName = 'jd-match-cv-demo',
  [string]$ArtifactStackName = 'jd-match-cv-artifacts',
  [switch]$ProjectCredentials
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'aws-env.ps1') -ProjectCredentials:$ProjectCredentials
$projectRoot = Split-Path -Parent $PSScriptRoot

function Read-AwsJson([string[]]$CommandArguments) {
  $response = & aws @CommandArguments --profile $Profile --region $Region --output json --no-cli-pager
  if ($LASTEXITCODE -ne 0) { throw ('AWS read failed: ' + $CommandArguments[0] + ' ' + $CommandArguments[1]) }
  return ($response | ConvertFrom-Json)
}

$identity = Read-AwsJson @('sts', 'get-caller-identity', '--query', '{Account:Account}')
$stack = Read-AwsJson @('cloudformation', 'describe-stacks', '--stack-name', $StackName,
  '--query', 'Stacks[0].{Status:StackStatus,Outputs:Outputs,Updated:LastUpdatedTime}')
$artifactStack = Read-AwsJson @('cloudformation', 'describe-stacks', '--stack-name', $ArtifactStackName,
  '--query', 'Stacks[0].{Status:StackStatus,Outputs:Outputs}')
function Stack-Output([string]$Name) {
  return ($stack.Outputs | Where-Object OutputKey -eq $Name).OutputValue
}
$url = Stack-Output 'FunctionUrl'
$table = Stack-Output 'TableName'
$bucket = Stack-Output 'CvBucketName'
$worker = Stack-Output 'ReviewWorkerName'
$queueUrl = Stack-Output 'ReviewFailureQueueUrl'
$artifactBucket = ($artifactStack.Outputs | Where-Object OutputKey -eq 'ArtifactBucketName').OutputValue
$functionQuery = '{Name:FunctionName,State:State,LastUpdateStatus:LastUpdateStatus,Runtime:Runtime,MemoryMB:MemorySize,TimeoutSeconds:Timeout,Architectures:Architectures,CodeSha256:CodeSha256,AsyncReview:Environment.Variables.JD_ASYNC_REVIEW}'
$apiConfig = Read-AwsJson @('lambda', 'get-function-configuration', '--function-name', ($StackName + '-api'), '--query', $functionQuery)
$workerConfig = $null
$mapping = $null
$queue = $null
if ($worker) {
  $workerConfig = Read-AwsJson @('lambda', 'get-function-configuration', '--function-name', $worker, '--query', $functionQuery)
  $mapping = Read-AwsJson @('lambda', 'list-event-source-mappings', '--function-name', $worker,
    '--query', 'EventSourceMappings[].{UUID:UUID,State:State,LastProcessingResult:LastProcessingResult,BatchSize:BatchSize,RetryAttempts:MaximumRetryAttempts,MaximumRecordAgeSeconds:MaximumRecordAgeInSeconds,Filters:FilterCriteria,FailureDestination:DestinationConfig.OnFailure.Destination}')
  $queue = Read-AwsJson @('sqs', 'get-queue-attributes', '--queue-url', $queueUrl,
    '--attribute-names', 'MessageRetentionPeriod', 'SqsManagedSseEnabled', 'ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible')
}
$dynamo = Read-AwsJson @('dynamodb', 'describe-table', '--table-name', $table,
  '--query', 'Table.{Status:TableStatus,BillingMode:BillingModeSummary.BillingMode,Stream:StreamSpecification,Indexes:GlobalSecondaryIndexes[].{Name:IndexName,Status:IndexStatus,Projection:Projection.ProjectionType}}')
$alarms = Read-AwsJson @('cloudwatch', 'describe-alarms', '--alarm-name-prefix', ($StackName + '-review-'),
  '--query', 'MetricAlarms[].{Name:AlarmName,State:StateValue,Metric:MetricName,Namespace:Namespace,Threshold:Threshold,ActionCount:length(AlarmActions)}')
$logs = Read-AwsJson @('logs', 'describe-log-groups', '--log-group-name-prefix', ('/aws/lambda/' + $StackName),
  '--query', 'logGroups[].{Name:logGroupName,RetentionDays:retentionInDays}')
$cvAccess = Read-AwsJson @('s3api', 'get-public-access-block', '--bucket', $bucket)
$cvEncryption = Read-AwsJson @('s3api', 'get-bucket-encryption', '--bucket', $bucket)
$artifactAccess = Read-AwsJson @('s3api', 'get-public-access-block', '--bucket', $artifactBucket)
$artifactEncryption = Read-AwsJson @('s3api', 'get-bucket-encryption', '--bucket', $artifactBucket)
$quota = Read-AwsJson @('lambda', 'get-account-settings', '--query', '{Concurrency:AccountLimit.ConcurrentExecutions,Functions:AccountUsage.FunctionCount}')
$page = Invoke-WebRequest -Uri $url -UseBasicParsing
$jobsResponse = Invoke-WebRequest -Uri ($url.TrimEnd('/') + '/api/jobs') -UseBasicParsing
$jobs = @($jobsResponse.Content | ConvertFrom-Json)
$sourceCommit = & git -c ('safe.directory=' + $projectRoot.Replace('\', '/')) -C $projectRoot rev-parse HEAD
$report = [ordered]@{
  recordedAt = (Get-Date).ToUniversalTime().ToString('o')
  region = $Region
  account = $identity.Account
  stackName = $StackName
  stackStatus = $stack.Status
  artifactStackStatus = $artifactStack.Status
  sourceCommitAtCollection = $sourceCommit
  url = $url
  api = $apiConfig
  worker = $workerConfig
  eventSourceMappings = @($mapping)
  queue = $queue
  dynamo = $dynamo
  alarms = @($alarms)
  logs = @($logs)
  s3 = @{ cvPublicAccess = $cvAccess; cvEncryption = $cvEncryption; artifactPublicAccess = $artifactAccess; artifactEncryption = $artifactEncryption }
  quota = $quota
  publicReadiness = @{ homeStatus = [int]$page.StatusCode; jobsStatus = [int]$jobsResponse.StatusCode; fictionalJobCount = $jobs.Count }
  evidenceScope = 'Resource configuration and two public GET requests only. No CV submission, load test, worker execution proof or Billing measurement.'
}
$reportPath = Join-Path $projectRoot '.local/aws-deploy/deployment.json'
$report | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath $reportPath -Encoding utf8
Write-Output ([ordered]@{ status=$stack.Status; url=$url; workerState=$workerConfig.State; mappingStates=@($mapping | ForEach-Object State); jobs=$jobs.Count; evidence=$reportPath } | ConvertTo-Json -Depth 4)
