import { chmod, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { GenericContainer, Wait } from "testcontainers";
import type { TestProject } from "vitest/node";

import "./aws-emulator.ts";

const IMAGE = "abstraction-library/aws-emulator";
const PORT = 9297;

/**
 * Starts AWS Emulator (https://github.com/aws/aws-emulator) in Docker once
 * for the test run, and hands its endpoint, credentials and CA to the tests.
 */
export default async function setup(project: TestProject) {
  await GenericContainer.fromDockerfile(resolve(import.meta.dirname, "aws-emulator"))
    .withCache(true)
    .build(IMAGE, { deleteOnExit: false });

  // The emulator writes its credentials and CA here, so mount it from the host.
  const stateDir = await mkdtemp(join(tmpdir(), "aws-emulator-"));
  await chmod(stateDir, 0o777);

  const container = await new GenericContainer(IMAGE)
    .withCommand(["-p", String(PORT)])
    .withExposedPorts(PORT)
    .withBindMounts([{ source: stateDir, target: "/home/emulator/.aws/emulator" }])
    .withWaitStrategy(Wait.forLogMessage(/emulator server information/))
    .start();

  const files = join(stateDir, String(PORT));
  const credentials = await readFile(join(files, "emulator_credentials"), "utf8");

  const value = (key: string) => {
    const match = credentials.match(new RegExp(`^${key}\\s*=\\s*(\\S+)`, "m"));
    if (!match?.[1]) throw new Error(`${key} missing from emulator credentials`);

    return match[1];
  };

  project.provide("awsEmulator", {
    endpoint: `https://127.0.0.1:${container.getMappedPort(PORT)}`,
    region: "us-east-1",
    accessKeyId: value("aws_access_key_id"),
    secretAccessKey: value("aws_secret_access_key"),
    ca: await readFile(join(files, "ca.pem"), "utf8"),
  });

  return async () => {
    await container.stop();
    await rm(stateDir, { recursive: true, force: true });
  };
}
