#!/usr/bin/env python3
"""Create a ZPA application segment for the Visage mock at pacs-test.castletx.net."""

from __future__ import annotations

import json
import os
import sys

from zscaler import ZscalerClient

FQDN = "pacs-test.castletx.net"
SEGMENT_NAME = "pacs-test Visage mock"
# Home - Applications hosted in Lubbock (same home as keg-monitor)
SEGMENT_GROUP_ID = "72063831404183557"
# Home-LBB-Servers (HomeLab-ESX + Home-LBB-K8s connectors, dynamic discovery)
SERVER_GROUP_ID = "72063831404183610"


def main() -> int:
    missing = [name for name in ("ZSCALER_CLIENT_ID", "ZSCALER_CLIENT_SECRET", "ZSCALER_VANITY_DOMAIN", "ZSCALER_CUSTOMER_ID") if not os.environ.get(name)]
    if missing:
        print(f"missing env: {', '.join(missing)}", file=sys.stderr)
        return 2

    config = {
        "clientId": os.environ["ZSCALER_CLIENT_ID"],
        "clientSecret": os.environ["ZSCALER_CLIENT_SECRET"],
        "vanityDomain": os.environ["ZSCALER_VANITY_DOMAIN"],
        "customerId": os.environ["ZSCALER_CUSTOMER_ID"],
    }

    with ZscalerClient(config) as client:
        existing, _, err = client.zpa.application_segment.list_segments(query_params={"search": FQDN, "page_size": "100"})
        if err:
            print(f"list failed: {err}", file=sys.stderr)
            return 1
        for item in existing or []:
            domains = getattr(item, "domain_names", None) or []
            name = getattr(item, "name", "")
            if FQDN in domains or name == SEGMENT_NAME:
                print(json.dumps({"status": "exists", "id": str(getattr(item, "id", "")), "name": name, "domain_names": domains}, indent=2))
                return 0

        segment, response, err = client.zpa.application_segment.add_segment(
            name=SEGMENT_NAME,
            description="Lab Visage mock: TCP 6100 render + TCP 443 backend on Talos LB 10.128.1.40",
            domain_names=[FQDN],
            segment_group_id=SEGMENT_GROUP_ID,
            server_group_ids=[SERVER_GROUP_ID],
            tcp_port_range=[
                {"from": "443", "to": "443"},
                {"from": "6100", "to": "6100"},
            ],
            enabled=True,
            bypass_type="NEVER",
            health_reporting="ON_ACCESS",
            is_cname_enabled=True,
            tcp_keep_alive="0",
            icmp_access_type="NONE",
        )
        if err:
            print(f"create failed: {err}", file=sys.stderr)
            if response is not None:
                print(getattr(response, "get_body", lambda: response)(), file=sys.stderr)
            return 1

        print(
            json.dumps(
                {
                    "status": "created",
                    "id": str(getattr(segment, "id", "")),
                    "name": getattr(segment, "name", SEGMENT_NAME),
                    "domain_names": getattr(segment, "domain_names", [FQDN]),
                    "segment_group_id": SEGMENT_GROUP_ID,
                    "server_group_id": SERVER_GROUP_ID,
                    "tcp_ports": ["443", "6100"],
                },
                indent=2,
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
