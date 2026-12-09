import sys
sys.path.insert(0, '/tmp/opencode/df-analysis/pylib')
from capstone import Cs, CS_ARCH_X86, CS_MODE_64

BIN = '/home/dp/Games/dwarf-fortress-53.16/dwarfort'
data = open(BIN, 'rb').read()
start_va = int(sys.argv[1], 16)
length = int(sys.argv[2], 16) if len(sys.argv) > 2 else 0x200
off = start_va - 0x400000
code = data[off:off+length]
md = Cs(CS_ARCH_X86, CS_MODE_64)
for addr, size, mnem, opstr in md.disasm_lite(code, start_va):
    print(f"{addr:#x}:\t{mnem}\t{opstr}")
