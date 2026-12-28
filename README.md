# HIPS for OpenClaw

[HIPS](https://hips.com) is an AI inference marketplace on a distributed GPU network. This plugin adds it to OpenClaw as a model provider.

## Install

```sh
openclaw plugins install @hips-ai/openclaw-provider-hips
openclaw onboard --auth-choice hips-api-key
```

Create your API key at <https://console.hips.com/keys>. OpenClaw also reads it from `HIPS_API_KEY`.

## What you get

- Open-weight chat models with tool use, their context limits and their prices
- Thinking levels per model
- The provider id `hips`, for example `hips/deepseek-v4.1-flash`

## What it sends

- Your requests to `https://ai.hips.com/v1`, with your HIPS API key.
- Requests run in the Certified pool, with fallback off. See [Security at HIPS](https://hips.com/docs/security).
- The plugin itself sends no telemetry.

Docs: <https://hips.com/docs>. MIT license.
