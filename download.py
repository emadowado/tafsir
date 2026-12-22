
import os, subprocess, urllib.parse, json
from concurrent.futures import ThreadPoolExecutor
R = {
 "Alafasy_128kbps": "الشيخ مشاري راشد العفاسي",
 "MaherAlMuaiqly128kbps": "الشيخ ماهر المعيقلي",
 "Yasser_Ad-Dussary_128kbps": "الشيخ ياسر الدوسري",
 "Nasser_Alqatami_128kbps": "الشيخ ناصر القطامي",
 "Abdurrahmaan_As-Sudais_192kbps": "الشيخ عبدالرحمن السديس",
 "Saood_ash-Shuraym_128kbps": "الشيخ سعود الشريم",
 "Ghamadi_40kbps": "الشيخ سعد الغامدي",
 "Husary_128kbps": "الشيخ محمود خليل الحصري",
 "Minshawy_Murattal_128kbps": "الشيخ محمد صديق المنشاوي",
 "Abdul_Basit_Murattal_192kbps": "الشيخ عبدالباسط عبدالصمد",
 "Ali_Jaber_64kbps": "الشيخ علي جابر",
 "Muhammad_Ayyoub_128kbps": "الشيخ محمد أيوب",
 "Fares_Abbad_64kbps": "الشيخ فارس عباد",
 "ahmed_ibn_ali_al_ajamy_128kbps": "الشيخ أحمد بن علي العجمي",
 "Abu_Bakr_Ash-Shaatree_128kbps": "الشيخ أبوبكر الشاطري",
 "Hani_Rifai_192kbps": "الشيخ هاني الرفاعي",
 "Abdullah_Basfar_192kbps": "الشيخ عبدالله بصفر",
 "Khaalid_Abdullaah_al-Qahtaanee_192kbps": "الشيخ خالد القحطاني",
 "Hudhaify_128kbps": "الشيخ علي الحذيفي",
 "Abdullaah_3awwaad_Al-Juhaynee_128kbps": "الشيخ عبدالله عواد الجهني",
 "Salaah_AbdulRahman_Bukhatir_128kbps": "الشيخ صلاح بو خاطر",
 "mahmoud_ali_al_banna_32kbps": "الشيخ محمود علي البنا",
 "Mustafa_Ismail_48kbps": "الشيخ مصطفى إسماعيل",
 "Mohammad_al_Tablaway_128kbps": "الشيخ محمد الطبلاوي",
 "Ibrahim_Akhdar_32kbps": "الشيخ إبراهيم الأخضر",
 "Muhammad_Jibreel_128kbps": "الشيخ محمد جبريل",
 "Abdullah_Matroud_128kbps": "الشيخ عبدالله المطرود",
 "Salah_Al_Budair_128kbps": "الشيخ صلاح البدير",
 "Muhsin_Al_Qasim_192kbps": "الشيخ محسن القاسم",
 "khalefa_al_tunaiji_64kbps": "الشيخ خليفة الطنيجي",
 "Muhammad_AbdulKareem_128kbps": "الشيخ محمد عبدالكريم",
 "Ahmed_Neana_128kbps": "الشيخ أحمد نعينع",
 "Nabil_Rifa3i_48kbps": "الشيخ نبيل الرفاعي",
 "Sahl_Yassin_128kbps": "الشيخ سهل ياسين",
 "Akram_AlAlaqimy_128kbps": "الشيخ أكرم العلاقمي",
 "Ali_Hajjaj_AlSuesy_128kbps": "الشيخ علي حجاج السويسي",
}
ENROLL = ["001001","001002","001005","002255","018010","036001","036002","055001","055005","067001"]
TEST = ["050016","012004","019002","048001","078001","024035","093001","003190","056001","020014"]
jobs=[]
for f in R:
  for a in ENROLL: jobs.append(("data/"+f, a, "audio/enroll/"+f))
  for a in TEST: jobs.append(("data/"+f, a, "audio/test/"+f))
def get(j):
  folder,a,dst=j
  os.makedirs(dst, exist_ok=True)
  out=f"{dst}/{a}.mp3"
  if os.path.exists(out) and os.path.getsize(out)>2000: return (j, "ok")
  url="https://everyayah.com/"+urllib.parse.quote(folder)+f"/{a}.mp3"
  subprocess.run(["curl","-sfL","--retry","3","-o",out,url])
  ok=os.path.exists(out) and os.path.getsize(out)>2000
  if not ok and os.path.exists(out): os.remove(out)
  return (j, "ok" if ok else "fail")
with ThreadPoolExecutor(16) as ex: res=list(ex.map(get,jobs))
fails=[r[0] for r in res if r[1]!="ok"]
print("total",len(res),"fail",len(fails)); print(fails)
json.dump(R, open("reciters.json","w"), ensure_ascii=False, indent=1)
