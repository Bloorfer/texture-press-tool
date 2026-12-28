# inlines the latin part of the page's web fonts
import re,subprocess,base64
g=lambda u:subprocess.check_output(['curl','-sfL','-A','Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',u])
c=g(re.search(r'href="(https://fonts.googleapis.com/css2[^"]*)"',open('../src/index.html').read()).group(1)).decode()
o=''.join(re.sub(r'url\((https:[^)]+)\)',lambda m:'url(data:font/woff2;base64,'+base64.b64encode(g(m.group(1))).decode()+')',b)+'\n' for n,b in re.findall(r'/\* (\S+) \*/\s*(@font-face \{.*?\})',c,re.S) if n=='latin')
open('fonts.css','w').write(o);print(o.count('@font-face'),len(o))
