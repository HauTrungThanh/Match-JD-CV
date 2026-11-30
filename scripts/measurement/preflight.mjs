import { access } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { aws, options, root, save } from './common.mjs'

const config = options({ stack: { type: 'string' } })
const audit = {
  checkedAt: new Date().toISOString(), region: config.region ?? null,
  stack: config.stack ?? null, verified: false, blockers: [],
  local: {}, resources: null,
}
for (const [name, path] of Object.entries({
  defaultConfig: join(homedir(), '.aws/config'),
  defaultCredentials: join(homedir(), '.aws/credentials'),
})) {
  try { await access(path); audit.local[name] = true } catch { audit.local[name] = false }
}
audit.local.awsEnvironmentVariableNames = Object.keys(process.env).filter((name) => name.startsWith('AWS_'))
try {
  // Identity values stay in memory. Only presence of an authenticated identity is recorded.
  await aws(config, 'sts', 'get-caller-identity')
  audit.local.authenticated = true
} catch (error) {
  audit.local.authenticated = false
  audit.blockers.push(error.code === 'ENOENT' ? 'AWS CLI not installed or not in PATH' : error.message)
}
if (!config.region) audit.blockers.push('Region has not been selected')
if (!config.stack) audit.blockers.push('No deployed experiment stack has been identified')

if (!audit.blockers.length) {
  try {
    const stack = await aws(config, 'cloudformation', 'describe-stacks', [
      '--stack-name', config.stack, '--query', 'Stacks[0].{Tags:Tags,Status:StackStatus}',
    ])
    if (!stack.Tags?.some((tag) => tag.Key === 'Experiment' && tag.Value === 'jd-match-benchmark')) {
      audit.blockers.push('Stack must have Experiment=jd-match-benchmark tag before a bounded load run')
    }
    const resources = await aws(config, 'cloudformation', 'describe-stack-resources', [
      '--stack-name', config.stack, '--query', 'StackResources[].{id:LogicalResourceId,type:ResourceType,name:PhysicalResourceId}',
    ])
    const find = (id) => resources.find((item) => item.id === id)?.name
    const functionName = find('ApiFunction')
    const table = find('JobTable')
    const bucket = find('CvBucket')
    if (!functionName || !table || !bucket) throw new Error('Expected template resources missing')
    const lambda = await aws(config, 'lambda', 'get-function-configuration', [
      '--function-name', functionName, '--query',
      '{Runtime:Runtime,MemorySize:MemorySize,Timeout:Timeout,Architectures:Architectures,LastModified:LastModified,CodeSha256:CodeSha256,Version:Version,LoggingConfig:LoggingConfig,State:State,LastUpdateStatus:LastUpdateStatus,VpcId:VpcConfig.VpcId,Telemetry:Environment.Variables.JD_MEASURE_USAGE,AsyncReview:Environment.Variables.JD_ASYNC_REVIEW}',
    ])
    const url = await aws(config, 'lambda', 'get-function-url-config', ['--function-name', functionName])
    const dynamo = await aws(config, 'dynamodb', 'describe-table', ['--table-name', table, '--query',
      'Table.{BillingMode:BillingModeSummary.BillingMode,Status:TableStatus,Bytes:TableSizeBytes,Items:ItemCount,Indexes:GlobalSecondaryIndexes[].{Name:IndexName,Projection:Projection,Bytes:IndexSizeBytes,Items:ItemCount}}',
    ])
    const publicAccess = await aws(config, 's3api', 'get-public-access-block', ['--bucket', bucket])
    const encryption = await aws(config, 's3api', 'get-bucket-encryption', ['--bucket', bucket])
    const concurrency = await aws(config, 'lambda', 'get-function-concurrency', ['--function-name', functionName])
    if (lambda.Runtime !== 'nodejs22.x' || lambda.Timeout > 30 || lambda.MemorySize > 1024) {
      audit.blockers.push('Review changed Lambda configuration and recalculate the run budget')
    }
    if (lambda.Telemetry !== '1') audit.blockers.push('Enable JD_MEASURE_USAGE=1 on the approved experiment stack')
    if (lambda.AsyncReview === '1') audit.blockers.push('This synchronous benchmark does not collect worker or stream usage; use a separate approved async measurement plan')
    if (concurrency.ReservedConcurrentExecutions !== 2) audit.blockers.push('Review Lambda concurrency limit before this two-worker experiment')
    if (url.AuthType !== 'NONE') audit.blockers.push('Function URL authentication differs from the application session flow')
    if (!Object.values(publicAccess.PublicAccessBlockConfiguration ?? {}).every(Boolean)) audit.blockers.push('S3 public access block is incomplete')
    if (!encryption.ServerSideEncryptionConfiguration?.Rules?.some((rule) => rule.ApplyServerSideEncryptionByDefault?.SSEAlgorithm === 'AES256')) audit.blockers.push('S3 encryption differs from the SSE-S3 baseline')
    if (dynamo.BillingMode !== 'PAY_PER_REQUEST') audit.blockers.push('Review DynamoDB billing mode')
    if (['scope', 'secondary'].some((name) => !dynamo.Indexes?.some((index) => index.Name === name && index.Projection.ProjectionType === 'ALL'))) audit.blockers.push('DynamoDB indexes differ from the reviewed template')
    if (lambda.VpcId) audit.blockers.push('Review VPC resources and possible network charges before the run')
    audit.resources = { functionName, table, bucket, lambda, url: url.FunctionUrl, authType: url.AuthType,
      dynamo, concurrency, resourceTypes: resources.map((resource) => resource.type), publicAccess: publicAccess.PublicAccessBlockConfiguration, encryption: encryption.ServerSideEncryptionConfiguration }
    audit.verified = audit.blockers.length === 0
  } catch (error) { audit.blockers.push(error.message) }
}
await save(resolve(root, config.out, 'preflight.json'), audit)
console.log(JSON.stringify({ verified: audit.verified, blockers: audit.blockers, output: config.out }))
if (!audit.verified) process.exitCode = 2
