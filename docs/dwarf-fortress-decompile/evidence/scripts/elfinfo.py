import sys
from elftools.elf.elffile import ELFFile

f = open('/home/dp/Games/dwarf-fortress-53.16/dwarfort', 'rb')
elf = ELFFile(f)

# 1) PLT stub -> symbol name
rela = elf.get_section_by_name('.rela.plt')
dynsym = elf.get_section_by_name('.dynsym')
pltsec = elf.get_section_by_name('.plt.sec')
gotplt = elf.get_section_by_name('.got.plt')
syms = {}
if rela is not None:
    for i, rel in enumerate(rela.iter_relocations()):
        sym = dynsym.get_symbol(rel.entry.r_info_sym)
        # PLT stub layout: .plt.sec entries are 16 bytes? Actually first entry etc. Map GOT slot -> stub by order in .plt (16-byte entries starting at .plt+16?) For .plt.sec, entry i corresponds to rela i, stub addr = pltsec_addr + i*16
        stub = pltsec.header.sh_addr + i*16
        syms[stub] = sym.name
for va in [0x425090, 0x4236a0]:
    print(f"PLT {va:#x} = {syms.get(va)}")

# 2) FDE ranges near target address
target = 0x1de5b81
cie = None
try:
    dwarf = elf.get_dwarf_info()
    # eh_frame via dwarfinfo? elftools: get_dwarf_info handles .eh_frame? Use dwarf.eh_frame_entries? fallback manual parse below
    entries = list(dwarf.EH_CFI_entries())
    print("EH entries:", len(entries), type(entries[0]) if entries else None)
    for e in entries:
        try:
            hdr = e.header
        except Exception:
            continue
        if 'initial_location' in hdr and 'address_range' in hdr:
            lo = hdr['initial_location']; hi = lo + hdr['address_range']
            if lo <= target < hi:
                print(f"FDE containing {target:#x}: start={lo:#x} range={hdr['address_range']:#x} end={hi:#x}")
except Exception as ex:
    print("eh parse failed:", ex)
