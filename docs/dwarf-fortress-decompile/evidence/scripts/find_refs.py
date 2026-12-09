import sys, re
sys.path.insert(0, '/tmp/opencode/df-analysis/pylib')
from capstone import Cs, CS_ARCH_X86, CS_MODE_64
from capstone.x86 import X86_OP_MEM, X86_REG_RIP

BIN = '/home/dp/Games/dwarf-fortress-53.16/dwarfort'
data = open(BIN, 'rb').read()
TEXT_OFF, TEXT_VA, TEXT_SIZE = 0x25820, 0x425820, 0x1c6e516
text = data[TEXT_OFF:TEXT_OFF+TEXT_SIZE]

def va(off): return off + 0x400000

targets = {}
def add(name, s):
    idx = data.find(s)
    if idx >= 0:
        targets.setdefault(va(idx), []).append(name)

for s in [b'Preparing elevation...', b'Setting temperature...', b'Running rivers...',
          b'Forming lakes', b'and minerals...', b'Growing vegetation...', b'Verifying terrain...',
          b'Importing wildlife...', b'Recounting legends...', b'Finished prehistory...',
          b'Placing civilizations...', b'Making cave civilizations...', b'Making cave pops...',
          b'Placing other beasts...', b'Placing megabeasts...', b'Placing good/evil...',
          b'Placing caves...', b'Prehistory init...', b'Finalizing civ mats...',
          b'Finalizing art...', b'Finalizing uniforms...', b'Finalizing sites...',
          b'LACK OF PEAKS', b'MEDIUM ELEVATION REJECTION', b'LOW ELEVATION REJECTION',
          b'HIGH ELEVATION REJECTION', b'LACK OF EDGE OCEANS', b'RAINFALL REJECTION',
          b'DRAINAGE REJECTION', b'SAVAGERY REJECTION', b'VOLCANISM REJECTION',
          b'LACK OF VOLCANOS', b'SWAMP REJECTION', b'DESERT REJECTION', b'FOREST REJECTION',
          b'MOUNTAIN REJECTION', b'OCEAN REJECTION', b'GLACIER REJECTION', b'TUNDRA REJECTION',
          b'GRASSLAND REJECTION', b'HILLS REJECTION', b'LACK OF RIVERS', b'TOO MANY REGIONS',
          b'LACK OF MOUNTAIN CAVES', b'LACK OF LOW-LYING CAVES', b'NO CIVILIZATIONS AVAILABLE',
          b'ELEVATION_FREQUENCY', b'RAIN_FREQUENCY', b'DRAINAGE_FREQUENCY', b'TEMPERATURE_FREQUENCY',
          b'SAVAGERY_FREQUENCY', b'VOLCANISM_FREQUENCY', b'MEDIUM REGION', b'CREATE WORLD NOW = ',
          b'Generating world using parameter', b'[WORLD_GEN]', b'prefs/world_gen.txt',
          b'Unrecognized World Gen Token: ', b'Historical figures: ']:
    add(s.decode(), s)

md = Cs(CS_ARCH_X86, CS_MODE_64)
md.detail = True
finds = []  # (targetVA, insnVA, mnemonic, op_str)
count = 0
for insn in md.disasm(text, TEXT_VA):
    count += 1
    for op in insn.operands:
        if op.type == X86_OP_MEM and op.mem.base == X86_REG_RIP:
            t = insn.address + insn.size + op.mem.disp
            if t in targets:
                finds.append((t, insn.address, insn.mnemonic + ' ' + insn.op_str))
    if count % 2000000 == 0:
        print(f"...{count} insns, {len(finds)} finds", file=sys.stderr)

name_of = {}
for t, names in targets.items():
    name_of[t] = names[0]
finds.sort(key=lambda x: x[1])
for t, a, txt in finds:
    print(f"{a:#x}\t-> {name_of[t]!r} ({t:#x})\t{txt[:100]}")
print(f"total insns {count}, finds {len(finds)}", file=sys.stderr)
