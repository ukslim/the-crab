import torch, soundfile as sf, numpy as np, sys
from demucs.pretrained import get_model
from demucs.apply import apply_model
S='/private/tmp/claude-502/-Users-john-hartnup-crab/4e1e28fb-46bc-4043-8565-4f3996ee6da4/scratchpad/'
m=get_model('htdemucs'); m.eval()
x,sr=sf.read(S+'song44.wav',dtype='float32'); assert sr==44100
wav=torch.from_numpy(x.T)[None]
ref=wav.mean(0); 
with torch.no_grad(): out=apply_model(m,wav,device='cpu',split=True,overlap=0.25,progress=False)[0]
v=out[m.sources.index('vocals')].numpy().T
sf.write(S+'vocals.wav',v,44100); print('done',v.shape)
