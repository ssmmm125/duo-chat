import json,urllib.request,io,os,sys,uuid
from PIL import Image, ImageOps
U="https://tycjxfcxjdebgrjumuqq.supabase.co"; K="sb_publishable_T3O160-XN2Z5jhA_wwjZMw_Ke1_0zFq"
def req(path,data=None,h=None,method="POST"):
    r=urllib.request.Request(U+path,data=data,method=method,headers=h or {})
    try:
        with urllib.request.urlopen(r) as x: return json.loads(x.read() or b"null")
    except urllib.error.HTTPError as e: print("ERR",path,e.code,e.read()[:300]); sys.exit(1)
j={"apikey":K,"Content-Type":"application/json"}
s=req("/auth/v1/signup",json.dumps({"email":"upl@duo-chat.app","password":"Upl-"+os.urandom(6).hex()+"Aa1","data":{"invite_code":"UPLOADER01"}}).encode(),j)
tok=s.get("access_token"); uid=s["user"]["id"]; print("uid",uid,bool(tok))
a={"apikey":K,"Authorization":"Bearer "+tok}
files="b0e6e26c b049f1e9 6fc5b4ef d55aa3ad 0ecbf6b7 2a380a45 461590b4 4166e98b".split()
for i,f in enumerate(files,1):
    im=ImageOps.exif_transpose(Image.open(f"/downloads/image-{f}.jpg")).convert("RGB"); im.thumbnail((900,900))
    b=io.BytesIO(); im.save(b,"JPEG",quality=75); p=f"{uid}/{uuid.uuid4()}.jpg"
    req(f"/storage/v1/object/media/{p}",b.getvalue(),{**a,"Content-Type":"image/jpeg"})
    req("/rest/v1/memories",json.dumps({"created_by":uid,"title":f"ذكرى {i}","media_path":p}).encode(),{**a,"Content-Type":"application/json","Prefer":"return=minimal"})
    print("ok",i,im.size,len(b.getvalue()))
