"""Wording that has worked on three live films. Build job lists from these, do not write the tails again.
from prompts import *; json.dump([scene(...), singer(...)], open('jobs.json','w'), ensure_ascii=False)"""
import math
U='https://cssstudio.app/artifacts/mv-fallback/'
url=lambda f:f if f.startswith('http') else U+f
FRAME=" Photorealistic frame from a real live concert film, cinema camera, real skin and cloth, fine film grain. Exposed so that the subject reads clearly on a phone. Ultra-wide 21:9 filled edge to edge. Natural anatomy, two hands with five fingers each. No lettering, no captions, no seals, no logos."
MOVE=" Real live concert film footage, one continuous shot with no cuts, real physics, natural bodies. No new objects or people appear. No lettering, no captions."
SING=" His mouth follows the sung syllables precisely with open vowels, lips clearly visible, and rests just parted when there is no voice. His eyes stay open, with only a few quick natural blinks. Natural small movements of head and shoulders. His hands stay out of the frame. The background stays soft; nothing new enters the frame. No lettering, no captions."
def still(name,text,palette='',refs=()):
    """5 credits. refs only for the performer's face (actor card) or the venue; never pass the venue picture for a close-up of the singer."""
    i=dict(prompt=text+' '+palette+FRAME,aspect_ratio='21:9',resolution='2K')
    if refs: i['input_urls']=[url(r) for r in refs]
    return dict(name='k-'+name,kind='image',credits=5,model='gpt-image-2-image-to-image' if refs else 'gpt-image-2-text-to-image',input=i)
def scene(name,picture,motion,secs=6):
    """8 credits a second. Musicians, dancers, audience, scenery, most aerials."""
    return dict(name='v-'+name,kind='video',credits=secs*8,model='grok-imagine/image-to-video',input=dict(prompt=motion+MOVE,image_urls=[url(picture)],duration=str(secs),resolution='1080p',mode='normal'))
def big(name,picture,motion,secs=8):
    """42.5 credits a second. One spectacle per song."""
    return dict(name='v-'+name,kind='video',credits=math.ceil(42.5*secs),model='kling-4.0/keyframe-to-video',input=dict(prompt='Starting exactly from @first_frame. '+motion+MOVE,duration=str(secs),resolution='1080p',first_frame_url=url(picture)))
def singer(name,picture,vocal_url,secs,mood,woman=False):
    """20.4 credits a second. vocal_url = that stretch of the SEPARATED vocal, cut at breaths, 5-10 s."""
    t=SING.replace('His ','Her ').replace('his ','her ') if woman else SING
    return dict(name='v-'+name,kind='video',credits=math.ceil(secs*20.4),model='kling/ai-avatar-pro',input=dict(image_url=url(picture),audio_url=vocal_url,prompt=mood+' Live concert performance.'+t))
cost=lambda jobs:sum(j['credits'] for j in jobs)
