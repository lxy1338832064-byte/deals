"""Create a private, single-use account activation link without handling passwords."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
parser=argparse.ArgumentParser()
parser.add_argument('username')
parser.add_argument('--local', action='store_true')
args=parser.parse_args()
username=args.username.lower()
if not re.fullmatch(r'[a-z0-9_-]{3,32}',username):
    parser.error('Username must be 3-32 lowercase letters, digits, _ or -')
root=Path(__file__).resolve().parent.parent
folder=root/'data'/'invitations'
folder.mkdir(parents=True,exist_ok=True)
token=secrets.token_hex(32)
expires=int(time.time()*1000)+7*86400000
sql=folder/(username+'-insert.sql')
sql.write_text("INSERT INTO invitations(token_hash,username,expires_at) VALUES ('"+hashlib.sha256(token.encode()).hexdigest()+"','"+username+"',"+str(expires)+");",encoding='utf-8')
command=['npx.cmd' if os.name=='nt' else 'npx','--yes','wrangler@latest','d1','execute','ACCOUNTS_DB','--local' if args.local else '--remote','--file',str(sql)]
result=subprocess.run(command,cwd=root,capture_output=True,text=True,encoding='utf-8')
if result.returncode:
    print(result.stdout);print(result.stderr);raise SystemExit(result.returncode)
base='http://localhost:8788' if args.local else 'https://deals-lxy1338832064.pages.dev'
link=base+'/uniqlo/#invite='+token
output=folder/(username+('-local' if args.local else '')+'.txt')
output.write_text('用户名：'+username+'\n一次性设置密码链接（7 天内有效）：\n'+link+'\n此链接只能使用一次，请仅交给对应账号的使用者。\n',encoding='utf-8')
print('Invitation saved to:',output)
