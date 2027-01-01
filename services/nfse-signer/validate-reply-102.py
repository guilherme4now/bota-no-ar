"""Validate the government XML in memory, never log fiscal data."""
import sys
from pathlib import Path
from lxml import etree

def validate(xml, kind, key, dps_id):
    if len(xml) > 8_000_000 or b'<!DOCTYPE' in xml or b'<!ENTITY' in xml:
        raise ValueError("XML fora do escopo")
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    ns = {"n": "http://www.sped.fazenda.gov.br/nfse"}
    root = etree.fromstring(xml, parser)
    path = Path(__file__).parent / "schemas" / "1.02" / ("NFSe_v1.02.xsd" if kind == "note" else "evento_v1.02.xsd")
    etree.XMLSchema(etree.parse(str(path), parser)).assertValid(root)
    if root.get("versao") != "1.02":
        raise ValueError("Versão incompatível")
    if kind == "note":
        info = root.find("n:infNFSe", namespaces=ns)
        dps = info.find("n:DPS", namespaces=ns)
        inf = dps.find("n:infDPS", namespaces=ns)
        if (info.get("Id") != "NFS" + key or dps.get("versao") != "1.02"
            or inf.get("Id") != dps_id or inf.findtext("n:tpAmb", namespaces=ns) != "2"):
            raise ValueError("Resposta incompatível com a DPS")
    elif kind == "event":
        info = root.find("n:infEvento", namespaces=ns)
        request = info.find("n:pedRegEvento", namespaces=ns)
        inf = request.find("n:infPedReg", namespaces=ns)
        if (info.get("Id") != "EVT" + key + "101101001" or info.findtext("n:nSeqEvento", namespaces=ns) != "001" or request.get("versao") != "1.02"
            or inf.get("Id") != "PRE" + key + "101101"
            or inf.findtext("n:tpAmb", namespaces=ns) != "2"
            or inf.findtext("n:chNFSe", namespaces=ns) != key or inf.find("n:e101101", namespaces=ns) is None):
            raise ValueError("Evento incompatível")
    else:
        raise ValueError("Tipo inválido")

if __name__ == "__main__":
    try:
        validate(sys.stdin.buffer.read(8_000_001), *sys.argv[1:])
    except (ValueError, etree.LxmlError, OSError, TypeError, AttributeError):
        sys.exit(1)
