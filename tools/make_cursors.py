# 사이트 마우스 그림(img/cursor)을 도트 격자에서 만든다. 실행: python3 tools/make_cursors.py img/cursor  (2026-12-09)
import zlib, struct, sys
out = sys.argv[1]
P = {'.':(0,0,0,0),'o':(12,9,24,255),'w':(243,239,251,255),'h':(255,255,255,255),'y':(255,160,112,255),'g':(232,104,70,255),'s':(184,69,44,255),'a':(255,150,100,120)}
# 사이트 색(2026-12-09): 테두리 = 바탕 --bg, 몸통 = 글자 --text, 아래쪽·소매 = 대표색 --accent → --cta 짙은 주황, 바깥 a = 은은한 살구 빛 테두리
ARROW = [
"o...........",
"oo..........",
"oho.........",
"ohwo........",
"ohwwo.......",
"ohwwwo......",
"ohwwwwo.....",
"ohwwwwwo....",
"ohwwwwwyo...",
"ohwwwwyyyo..",
"ohwwwyygggo.",
"ohwwyoooooo.",
"ohwoyyo.....",
"oho.oygo....",
"oo..oygo....",
"o....oygo...",
".....oygo...",
"......oo....",
]
HAND = [
".....oo.........",
"....ohwo........",
"....ohwo........",
"....ohwo........",
"....ohwoooo.....",
"....ohwohwoooo..",
".oo.ohwohwohwoo.",
"ohwoohwwwwohwwwo",
"ohwwohwwwwwwwwwo",
".ohwwwwwwwwwwwwo",
"..ohwwwwwwwwwwwo",
"..ohwwwwwwwwwwo.",
"...owwwwwwwwwwo.",
"...owwwwwwwwwo..",
"....owwwwwwwwo..",
"....oyygggggso..",
"....oyygggggso..",
"....oooooooooo..",
]

# 입력칸(I자): 위아래 머리는 글자색, 가운데 줄은 대표색
TEXT = [
"ooo.ooo",
"owwowwo",
"oooyooo",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"..oyo..",
"oooyooo",
"owwowwo",
"ooo.ooo",
]
# 정보가 뜨는 칸(돋보기): 렌즈는 글자색, 손잡이는 대표색
HELP = [
"...ooooo.......",
"..ohhwwwo......",
".ohwwwwwwo.....",
"ohwwwwwwwwo....",
"ohwwwwwwwwo....",
"ohwwwwwwwwo....",
"owwwwwwwwwo....",
"owwwwwwwwwo....",
".owwwwwwwo.....",
"..owwwwwoyo....",
"...oooooyyyo...",
"........oyyyo..",
".........oyyyo.",
"..........oyyo.",
"...........oo..",
]
# 기다리는 중(모래시계): 모래는 대표색
WAIT = [
"ooooooooooo",
"owwwwwwwwwo",
"ooooooooooo",
".owyyyyywo.",
".owyyyyywo.",
"..owyyywo..",
"...owywo...",
"....oyo....",
"...owwwo...",
"..owwywwo..",
".owwyyywwo.",
".owyyyyywo.",
"ooooooooooo",
"owwwwwwwwwo",
"ooooooooooo",
]
def forbid(n=15):
    """누를 수 없음: 짙은 주황 고리 + 빗금, 안팎 테두리는 바탕색"""
    c = (n - 1) / 2
    g = [["." for _ in range(n)] for _ in range(n)]
    for y in range(n):
        for x in range(n):
            d = ((x - c) ** 2 + (y - c) ** 2) ** 0.5
            if c - 2.2 <= d <= c - 0.4 or (d < c - 1 and abs((x - c) - (y - c)) <= 1.2):
                g[y][x] = "g"
    out = [r[:] for r in g]
    for y in range(n):
        for x in range(n):
            inner = ((x - c) ** 2 + (y - c) ** 2) ** 0.5 < c - 1
            if inner and g[y][x] == ".": out[y][x] = "a"   # 안쪽은 은은한 빛으로 채워 빗금이 또렷하게
            elif g[y][x] == "." and any(0 <= y + dy < n and 0 <= x + dx < n and g[y + dy][x + dx] == "g" for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out[y][x] = "o"
    return ["".join(r) for r in out]
FORBID = forbid()
def glow(grid):
    """테두리 바깥에 살구 빛 1칸(어두운 바탕에서도 보이게). 격자가 한 칸씩 커져 클릭 지점도 1칸 옮겨진다."""
    w = len(grid[0]) + 2
    g = ["." * w] + ["." + r + "." for r in grid] + ["." * w]
    out = [list(r) for r in g]
    for y, r in enumerate(g):
        for x, c in enumerate(r):
            if c == "." and any(0 <= y + dy < len(g) and 0 <= x + dx < w and g[y + dy][x + dx] == "o" for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out[y][x] = "a"
    return ["".join(r) for r in out]
def png(grid, scale, path):
    h=len(grid)*scale; w=max(map(len,grid))*scale
    raw=b''
    for row in grid:
        line=b''.join(bytes(P[c])*scale for c in row.ljust(w//scale,'.'))
        raw+= (b'\x00'+line)*scale
    def chunk(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b''))
for name,g in (('arrow',ARROW),('hand',HAND),('text',TEXT),('help',HELP),('wait',WAIT),('forbid',FORBID)):
    assert len(set(map(len,g)))==1,(name,set(map(len,g)))
    g = glow(g)
    png(g,1,f'{out}/{name}.png'); png(g,2,f'{out}/{name}@2x.png'); pass
