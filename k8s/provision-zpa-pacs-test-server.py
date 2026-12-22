#!/usr/bin/env python3
"""Attach a static backend (10.128.1.40) so App Connectors need no DNS for pacs-test."""

from __future__ import annotations

import json
import os
import sys

from zscaler import ZscalerClient

SEGMENT_ID = "72063831404183738"
SERVER_GROUP_NAME = "pacs-test Visage mock Servers"
SERVER_NAME = "pacs-test-visage-mock"
SERVER_ADDRESS = "10.128.1.40"
# HomeLab-ESX + Home-LBB-K8s
CONNECTOR_GROUP_IDS = ["72063831404183599", "72063831404183657"]


def main() -> int:
    config = {
        "clientId": os.environ["ZSCALER_CLIENT_ID"],
        "clientSecret": os.environ["ZSCALER_CLIENT_SECRET"],
        "vanityDomain": os.environ["ZSCALER_VANITY_DOMAIN"],
        "customerId": os.environ["ZSCALER_CUSTOMER_ID"],
    }

    with ZscalerClient(config) as client:
        servers, _, err = client.zpa.servers.list_servers(query_params={"search": SERVER_NAME, "page_size": "50"})
        if err:
            print(f"list servers failed: {err}", file=sys.stderr)
            return 1
        server = next((s for s in servers or [] if getattr(s, "name", "") == SERVER_NAME), None)
        if server is None:
            server, _, err = client.zpa.servers.add_server(
                name=SERVER_NAME,
                description="visage-mock LoadBalancer",
                address=SERVER_ADDRESS,
                enabled=True,
            )
            if err:
                print(f"create server failed: {err}", file=sys.stderr)
                return 1
            print(json.dumps({"server": "created", "id": str(server.id), "address": SERVER_ADDRESS}))
        else:
            print(json.dumps({"server": "exists", "id": str(server.id), "address": getattr(server, "address", SERVER_ADDRESS)}))

        server_id = str(server.id)

        groups, _, err = client.zpa.server_groups.list_groups(query_params={"search": SERVER_GROUP_NAME, "page_size": "50"})
        if err:
            print(f"list groups failed: {err}", file=sys.stderr)
            return 1

        group = next((g for g in groups or [] if getattr(g, "name", "") == SERVER_GROUP_NAME), None)
        if group is None:
            group, _, err = client.zpa.server_groups.add_group(
                name=SERVER_GROUP_NAME,
                description="Static LB for pacs-test Visage mock on Talos",
                enabled=True,
                dynamic_discovery=False,
                app_connector_group_ids=CONNECTOR_GROUP_IDS,
                server_ids=[server_id],
            )
            if err:
                print(f"create server group failed: {err}", file=sys.stderr)
                return 1
            print(json.dumps({"server_group": "created", "id": str(group.id), "name": group.name}))
        else:
            print(json.dumps({"server_group": "exists", "id": str(group.id), "name": group.name}))

        group_id = str(group.id)

        segment, _, err = client.zpa.application_segment.update_segment(
            segment_id=SEGMENT_ID,
            name="pacs-test Visage mock",
            description="Lab Visage mock: TCP 6100 render + TCP 443 backend on Talos LB 10.128.1.40",
            domain_names=["pacs-test.castletx.net"],
            segment_group_id="72063831404183557",
            server_group_ids=[group_id],
            tcp_port_range=[{"from": "443", "to": "443"}, {"from": "6100", "to": "6100"}],
            enabled=True,
            bypass_type="NEVER",
            health_reporting="ON_ACCESS",
            is_cname_enabled=True,
            tcp_keep_alive="0",
            icmp_access_type="NONE",
        )
        if err:
            print(f"update segment failed: {err}", file=sys.stderr)
            return 1
        print(
            json.dumps(
                {
                    "segment": "updated",
                    "id": SEGMENT_ID,
                    "server_group_id": group_id,
                    "backend": SERVER_ADDRESS,
                },
                indent=2,
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
