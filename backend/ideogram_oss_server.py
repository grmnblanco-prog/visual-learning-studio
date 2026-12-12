"""
Local FastAPI inference server for Ideogram Open-Weight models (github.com/ideogram-oss/ideogram4).

Usage:
  1. Create a Python 3.10+ venv with CUDA PyTorch installed.
  2. pip install -r backend/requirements-ideogram.txt
  3. (Optional) Set IDEOGRAM_MODEL_ID=ideogram-oss/ideogram4 (or ideogram-oss/ideogram4.6)
  4. python backend/ideogram_oss_server.py

Then set IDEOGRAM_OSS_ENDPOINT=http://127.0.0.1:8001 in .env
"""

import base64
import io
import os
from typing import Optional

import torch
import uvicorn
from diffusers import DiffusionPipeline
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MODEL_ID = os.getenv("IDEOGRAM_MODEL_ID", "ideogram-oss/ideogram4")
HOST = os.getenv("IDEOGRAM_HOST", "127.0.0.1")
PORT = int(os.getenv("IDEOGRAM_PORT", "8001"))

app = FastAPI(title="Visual Learning Studio - Ideogram OSS Worker")
_pipeline: Optional[DiffusionPipeline] = None


def get_pipeline() -> DiffusionPipeline:
    global _pipeline
    if _pipeline is None:
        dtype = torch.bfloat16 if torch.cuda.is_available() else torch.float32
        device = "cuda" if torch.cuda.is_available() else "cpu"
        pipe = DiffusionPipeline.from_pretrained(MODEL_ID, torch_dtype=dtype)
        pipe = pipe.to(device)
        _pipeline = pipe
    return _pipeline


class GenerateRequest(BaseModel):
    prompt: str
    width: int = 1024
    height: int = 768
    num_inference_steps: int = 28
    guidance_scale: float = 4.5
    seed: Optional[int] = None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_ID,
        "cuda_available": torch.cuda.is_available(),
        "loaded": _pipeline is not None,
    }


@app.post("/generate")
def generate(req: GenerateRequest):
    if not req.prompt.strip():
        raise HTTPException(status_code=400, detail="Prompt is required.")
    try:
        pipe = get_pipeline()
        generator = None
        if req.seed is not None:
            device = "cuda" if torch.cuda.is_available() else "cpu"
            generator = torch.Generator(device=device).manual_seed(req.seed)

        result = pipe(
            prompt=req.prompt,
            width=req.width,
            height=req.height,
            num_inference_steps=req.num_inference_steps,
            guidance_scale=req.guidance_scale,
            generator=generator,
        )
        image = result.images[0]
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
        return {
            "image_base64": b64,
            "model": MODEL_ID,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
