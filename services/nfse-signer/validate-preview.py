"""Local, network-free validation of signed DPS 1.02. No fiscal transmission."""
import sys
import base64
import hashlib
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from pathlib import Path
from lxml import etree

def validate(xml):
    if len(xml) > 128_000 or b'<!DOCTYPE' in xml or b'<!ENTITY' in xml:
        raise ValueError("XML fora do escopo")
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False)
    path = Path(__file__).parent / "schemas" / "1.02" / "DPS_v1.02.xsd"
    schema = etree.XMLSchema(etree.parse(str(path), parser))
    root = etree.fromstring(xml, parser)
    ns = {"n": "http://www.sped.fazenda.gov.br/nfse", "d": "http://www.w3.org/2000/09/xmldsig#"}
    if (root.tag != "{http://www.sped.fazenda.gov.br/nfse}DPS" or root.get("versao") != "1.02"
        or root.findtext("n:infDPS/n:tpAmb", namespaces=ns) != "2"
        or root.find("n:infDPS/n:IBSCBS", namespaces=ns) is None
        or root.find("d:Signature", namespaces=ns) is None):
        raise ValueError("Prévia 1.02 não assinada ou fora do ambiente restrito")
    schema.assertValid(root)
    inf = root.find("n:infDPS", namespaces=ns)
    sig = root.find("d:Signature", namespaces=ns)
    info = sig.find("d:SignedInfo", namespaces=ns)
    ref = info.find("d:Reference", namespaces=ns)
    if ref.get("URI") != "#" + inf.get("Id"):
        raise ValueError("Referência inválida")
    # Reparse each serialized subtree with its in-scope namespaces. libxml2
    # otherwise spuriously emits xmlns="" for deeper descendants of the subtree.
    def canonicalize(element):
        return etree.tostring(etree.fromstring(etree.tostring(element), parser),
                              method="c14n", exclusive=False, with_comments=False)
    canonical = canonicalize(inf)
    expected = base64.b64encode(hashlib.sha256(canonical).digest()).decode("ascii")
    if ref.findtext("d:DigestValue", namespaces=ns) != expected:
        raise ValueError("Digest inválido")
    cert = x509.load_der_x509_certificate(base64.b64decode(sig.findtext("d:KeyInfo/d:X509Data/d:X509Certificate", namespaces=ns), validate=True))
    public = cert.public_key()
    if not isinstance(public, rsa.RSAPublicKey):
        raise ValueError("Chave incompatível")
    public.verify(base64.b64decode(sig.findtext("d:SignatureValue", namespaces=ns), validate=True),
                  canonicalize(info),
                  padding.PKCS1v15(), hashes.SHA256())

if __name__ == "__main__":
    try:
        validate(sys.stdin.buffer.read(128_001))
    except (ValueError, etree.LxmlError, OSError, InvalidSignature, TypeError, AttributeError):
        # Never expose the XML, personal data or contents of validation errors.
        sys.exit(1)
