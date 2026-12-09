import sys, re
sys.path.insert(0, '/tmp/opencode/df-analysis/pylib')
from capstone import Cs, CS_ARCH_X86, CS_MODE_64

BIN = '/home/dp/Games/dwarf-fortress-53.16/dwarfort'
data = open(BIN, 'rb').read()
TEXT_OFF, TEXT_VA, TEXT_SIZE = 0x25820, 0x425820, 0x1c6e516
text = data[TEXT_OFF:TEXT_OFF+TEXT_SIZE]

def va(off): return off + 0x400000
targets = {}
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
          b'SAVAGERY_FREQUENCY', b'VOLCANISM_FREQUENCY', b'Generating world using parameter',
          b'Historical figures: ']:
    idx = data.find(s)
    if idx >= 0:
        targets[va(idx)] = s.decode()

md = Cs(CS_ARCH_X86, CS_MODE_64)
rip_re = re.compile(r'rip \+ (0x[0-9a-f]+)')
rip_re_neg = re.compile(r'rip - (0x[0-9a-f]+)')
finds = []
CHUNK = 1 << 20
for base in range(0, TEXT_SIZE, CHUNK):
    chunk = text[base:base+CHUNK+64]
    cva = TEXT_VA + base
    for addr, size, mnem, opstr in md.disasm_lite(chunk, cva):
        if 'rip' not in opstr:
            continue
        m = rip_re.search(opstr)
        if m:
            t = addr + size + int(m.group(1), 16)
        else:
            m = rip_re_neg.search(opstr)
            if not m: continue
            t = addr + size - int(m.group(1), 16)
        if t in targets:
            finds.append((addr, targets[t], mnem + ' ' + opstr[:120]))
    print(f"chunk @{base:#x} finds={len(finds)}", file=sys.stderr, flush=True)

finds.sort()
for a, name, txt in finds:
    print(f"{a:#x}\t{name!r}\t{txt}")
print(f"finds {len(finds)}", file=sys.stderr)
