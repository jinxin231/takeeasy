"""AI narration written for this film with the user's explicit authorization."""
import os,sys,json,hashlib,asyncio
from pathlib import Path
from tempfile import gettempdir
root=Path(__file__).resolve().parent
sys.path.append(str(Path(gettempdir())/'takeeasy-studio-20261212-v2'/'deps'))
import edge_tts
texts=json.loads((root/'lines.json').read_text('utf8'))
voice='zh-CN-YunxiNeural'
rate='+1%'
folder=root/'takes'
folder.mkdir(exist_ok=True)
def filename(i,s):
    key=hashlib.sha256((s+voice+rate).encode('utf8')).hexdigest()[:10]
    return folder/f'{i:02}-{key}.mp3'
async def main():
    for i,s in enumerate(texts):
        output=filename(i,s)
        if output.is_file() and output.stat().st_size>4096:continue
        for retry in range(3):
            try:
                await edge_tts.Communicate(s,voice,rate=rate,connect_timeout=8,receive_timeout=19).save(str(output))
                if output.stat().st_size<4096:raise ValueError('empty take')
                print(i,output.stat().st_size,flush=True)
                break
            except Exception:
                if retry==2:raise
                await asyncio.sleep(1+retry)
if __name__=='__main__':asyncio.run(main())
