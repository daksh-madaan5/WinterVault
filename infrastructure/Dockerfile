# syntax=docker/dockerfile:1
FROM public.ecr.aws/lambda/python:3.12

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN dnf upgrade --releasever=2023.12.20261209 -y libyaml-0.2.5-5.amzn2023.0.3 && dnf clean all

COPY infrastructure/requirements-lambda.txt /tmp/requirements-lambda.txt

RUN python -m pip install --no-cache-dir --only-binary=:all: -r /tmp/requirements-lambda.txt \
    && rm -f /tmp/requirements-lambda.txt

# Copy only runtime packages and required data/schema assets into ${LAMBDA_TASK_ROOT}.
# Note: tools/ is a namespace package (no tools/__init__.py in repo); contracts/__init__.py exists.
COPY backend/ ${LAMBDA_TASK_ROOT}/backend/
COPY tools/data/ ${LAMBDA_TASK_ROOT}/tools/data/
COPY tools/engine/ ${LAMBDA_TASK_ROOT}/tools/engine/
COPY datasets/ ${LAMBDA_TASK_ROOT}/datasets/
COPY contracts/__init__.py ${LAMBDA_TASK_ROOT}/contracts/__init__.py
COPY contracts/python/ ${LAMBDA_TASK_ROOT}/contracts/python/
COPY contracts/schema/wintervault.0.1.schema.json ${LAMBDA_TASK_ROOT}/contracts/schema/wintervault.0.1.schema.json

CMD ["backend.handler.lambda_handler"]
