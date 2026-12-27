import argparse, csv, hashlib, pathlib, subprocess
parser=argparse.ArgumentParser()
parser.add_argument('directory',nargs='?',default='private')
parser.add_argument('--remote',action='store_true')
args=parser.parse_args()
bucket='cutpress-private-audio'
rows=list(csv.DictReader(open('tracks.csv',encoding='utf-8-sig')))
if len(rows)!=60 or len({r['SHA256'] for r in rows})!=60: raise SystemExit('Invalid manifest')
paths=[]
for r in rows:
 p=pathlib.Path(args.directory)/(r['SKU']+'.flac')
 if hashlib.sha256(p.read_bytes()).hexdigest()!=r['SHA256']:raise SystemExit(str(p))
 paths.append(p)
print('60 FLAC verified')
if args.remote:
 for p in paths:
  subprocess.run(['npx','wrangler@4','r2','object','put',bucket+'/cutpress-private-audio/masters/'+p.name,'--file',str(p),'--remote'],check=True)
