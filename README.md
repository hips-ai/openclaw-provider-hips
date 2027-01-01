# HIPS for OpenClaw

[HIPS](https://hips.com) is an AI inference marketplace on a distributed GPU network. This plugin adds it to OpenClaw as a model provider.

## Install

```sh
openclaw plugins install npm:@hips-ai/openclaw-provider-hips
openclaw gateway restart
openclaw onboard --auth-choice hips-api-key
```

Create your API key at <https://console.hips.com/keys>. OpenClaw also reads it from `HIPS_API_KEY`.

## What you get

- Every chat model on HIPS with tool use, open-weight and proprietary, with context limits and prices
- Thinking levels per model
- New chat models and prices without an update
- Image generation and editing, speech, transcription and embeddings, on the same key
- The provider id `hips`, for example `hips/deepseek-v4.1-flash`

## What it sends

- Your requests to `https://ai.hips.com`, with your HIPS API key.
- A read of `https://hips.com/api/models` for the chat models, without your key. If it fails, the list in the package is used.
- Models with a Certified pool run in it, with fallback off. Proprietary models run on their maker's terms. See [Security at HIPS](https://hips.com/docs/security).
- The plugin itself sends no telemetry.

Docs: <https://hips.com/docs>. MIT license.
