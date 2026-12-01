# AWS Emulator (https://github.com/aws/aws-emulator). AWS publishes no prebuilt image.
# Dockerfile from https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html,
# with the architecture taken from `uname -m`: the legacy builder testcontainers
# uses leaves TARGETARCH empty.
FROM public.ecr.aws/amazonlinux/amazonlinux:2023-minimal
RUN ARCH=$(uname -m) \
    && curl -fsSL -o /tmp/aws-emulator.rpm \
       "https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/latest/aws-emulator-${ARCH}.rpm" \
    && rpm -i /tmp/aws-emulator.rpm && rm /tmp/aws-emulator.rpm \
    && mkdir -p /home/emulator && chown 1000 /home/emulator
USER 1000
ENV HOME=/home/emulator EMULATOR_BIND_ADDRESS=0.0.0.0 EMULATOR_TELEMETRY=off
ENTRYPOINT ["aws-emulator"]
