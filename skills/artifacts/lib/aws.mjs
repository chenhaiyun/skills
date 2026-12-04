// AWS clients and the stack outputs (bucket name, site URL, writer policy).
import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import { S3Client } from "@aws-sdk/client-s3";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";

export function clients(region) {
  return {
    s3: new S3Client({ region }),
    bedrock: new BedrockRuntimeClient({ region }),
    cfn: new CloudFormationClient({ region }),
  };
}

/** Stack outputs as {BucketName, Url, WriterPolicyArn}, or null when the stack does not exist. */
export async function stackOutputs(cfn, stack) {
  try {
    const r = await cfn.send(new DescribeStacksCommand({ StackName: stack }));
    const s = r.Stacks[0];
    return {
      status: s.StackStatus,
      parameters: (s.Parameters ?? []).map((p) => p.ParameterKey), // names only: NoEcho values read back as ****
      ...Object.fromEntries((s.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue])),
    };
  } catch (e) {
    if (e.name === "ValidationError" && /does not exist/.test(e.message)) return null;
    throw e;
  }
}

/** Outputs of a deployed stack, or a clear error saying what to do. */
export async function requireStack(cfn, stack, region) {
  const out = await stackOutputs(cfn, stack);
  if (!out?.BucketName) {
    throw new Error(`stack "${stack}" is not deployed in ${region}; run: artifacts deploy --region ${region}`);
  }
  return out;
}
