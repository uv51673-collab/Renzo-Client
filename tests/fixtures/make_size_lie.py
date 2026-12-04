# Makes a zip whose entry claims to be 100 bytes but really inflates to 1 MB (a "zip bomb" style lie).
import struct, sys, zipfile
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
z.writestr('saves/W/big.bin', b'\0' * (1024 * 1024))
z.close()
b = bytearray(open(sys.argv[1], 'rb').read())
i = b.find(b'PK\x01\x02'); struct.pack_into('<I', b, i + 24, 100)
j = b.find(b'PK\x03\x04'); struct.pack_into('<I', b, j + 22, 100)
open(sys.argv[1], 'wb').write(b)
