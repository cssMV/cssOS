#!/bin/bash
# SoulX-Singer SVC (singing voice conversion), CPU. Re-runnable.
set -e; cd /srv/svc
[ -d repo ] || git clone -q https://github.com/Soul-AILab/SoulX-Singer repo
git -C repo checkout -q e7cb72478bfd7fa67156db53bfc9a691cfcab314
[ -d ve ] || python3 -m venv ve
ve/bin/pip install -q torch==2.8.0+cpu torchaudio==2.8.0+cpu --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple --prefer-binary
ve/bin/pip install -q --prefer-binary "numpy<2" transformers==4.41.2 librosa omegaconf scipy soundfile tqdm accelerate==1.11.0 fastapi uvicorn boto3 pedalboard demucs==4.0.1
mkdir -p w
g(){ echo "$3  $1" | sha256sum -c --status 2>/dev/null || curl -sL -o "$1" "$2"; echo "$3  $1" | sha256sum -c; }
g w/model-svc.pt https://huggingface.co/Soul-AILab/SoulX-Singer/resolve/main/model-svc.pt 38e72d9e15be6eef3cc937daaf81421a7b5b546816786530bb9aa346cee5d43c
g w/rmvpe.pt https://huggingface.co/Soul-AILab/SoulX-Singer-Preprocess/resolve/main/rmvpe/rmvpe.pt 6d62215f4306e3ca278246188607209f09af3dc77ed4232efdd069798c4ec193
export HF_HOME=/srv/svc/hf
ve/bin/python -c "
from huggingface_hub import snapshot_download as d
d('openai/whisper-base',allow_patterns=['*.json','*.txt','model.safetensors'])
import torch,transformers,pedalboard;print(torch.__version__,transformers.__version__,pedalboard.__version__)"
echo INSTALL-OK; du -sh /srv/svc
