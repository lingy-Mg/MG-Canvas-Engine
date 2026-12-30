"""Refresh the offline invite. Requires qrcode only when replacing the code."""

import argparse
import json
import re
from datetime import date
from pathlib import Path

import qrcode


def main():
    parser = argparse.ArgumentParser(description="更新公告里的微信加群码")
    parser.add_argument("url", help="从微信群二维码读出的原始邀请链接")
    parser.add_argument("expires_on", type=date.fromisoformat, help="失效日 YYYY-MM-DD（北京时间零点）")
    args = parser.parse_args()
    if not re.fullmatch(r"https://weixin\.qq\.com/g/[a-zA-Z0-9_-]+", args.url):
        parser.error("需要微信的群邀请链接")
    # Inline SVG works in the desktop CSP and the single-file offline editor.
    code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4)
    code.add_data(args.url)
    matrix = code.get_matrix()
    path = "".join(
        f"M{run.start()} {y}h{len(run[0])}"
        for y, row in enumerate(matrix)
        for run in re.finditer("1+", "".join("1" if cell else "0" for cell in row))
    )
    data = {"expiresOn": args.expires_on.isoformat(), "size": len(matrix), "path": path}
    target = Path(__file__).resolve().parents[1] / "app/wechat-invite.json"
    target.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
