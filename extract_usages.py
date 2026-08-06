import os
import re
import json

def extract_jsx_opening_tag(content, tag_name):
    # Match <TagName ... > or <TagName ... />
    # Handles multiline tags
    pattern = re.compile(f'<{tag_name}(\\s+[^>]*?)?(/)?>', re.DOTALL)
    matches = []
    for match in pattern.finditer(content):
        start = match.start()
        end = match.end()
        # Find line number
        line_num = content.count('\n', 0, start) + 1
        opening_tag_raw = match.group(0)
        # Flatten whitespace but preserve space within strings/braces (roughly)
        # Actually, simpler: replace all whitespace sequences with a single space
        flattened_tag = ' '.join(opening_tag_raw.split())
        
        props_str = match.group(1) or ""
        props = []
        if props_str:
            # Match name={...} or name="..." or name='...' or just name (boolean)
            # This regex is better at capturing the right prop values
            prop_pairs = re.findall(r'([a-zA-Z0-9]+)(?:=({.*?}|".*?"|\'.*?\'))?', props_str, re.DOTALL)
            for pname, pval in prop_pairs:
                if not pname: continue
                if pval:
                    props.append({
                        "name": pname,
                        "value": pval,
                        "source": f"{pname}={pval}"
                    })
                else:
                    props.append({
                        "name": pname,
                        "value": "true",
                        "source": pname
                    })

        # Get context (excerpt)
        lines = content.split('\n')
        ctx_start = max(0, line_num - 2)
        ctx_end = min(len(lines), line_num + 2)
        context = '\n'.join(lines[ctx_start:ctx_end])

        matches.append({
            "line": line_num,
            "openingTag": flattened_tag,
            "props": props,
            "context": context
        })
    return matches

files_to_check = []
for root, dirs, files in os.walk('src'):
    for file in files:
        if file.endswith('.tsx') or file.endswith('.ts'):
            files_to_check.append(os.path.join(root, file))
if os.path.exists('/tmp/migrate-to-tanstack/App.tsx.bak'):
    files_to_check.append('/tmp/migrate-to-tanstack/App.tsx.bak')

wrappers_def = [
    {"name": "ProtectedRoute", "file": "src/components/ProtectedRoute.tsx", "behavior": "redirects unauthenticated users to /auth, and checks roles/permissions"},
    {"name": "SessionGuard", "file": "src/components/SessionGuard.tsx", "behavior": "enforces single-session per user, shows dialog on kick"},
    {"name": "Can", "file": "src/components/Can.tsx", "behavior": "renders children only if the current user has the given permission"}
]

inventory = {
    "library": "supabase",
    "wrappers": [],
    "notes": ["caveats: complex nested prop objects might have trailing braces cut off in simple regex parser"]
}

for w in wrappers_def:
    w_data = {
        "name": w["name"],
        "file": w["file"],
        "behavior": w["behavior"],
        "props": [],
        "usages": []
    }
    
    if os.path.exists(w["file"]):
        with open(w["file"], 'r') as f:
            content = f.read()
            prop_interface = re.search(r'interface Props {(.*?)}', content, re.DOTALL)
            if prop_interface:
                prop_lines = prop_interface.group(1).split('\n')
                for pline in prop_lines:
                    pline = pline.strip()
                    if pline and not pline.startswith('/') and ':' in pline:
                        pname = pline.split(':')[0].strip().replace('?', '')
                        w_data["props"].append({"name": pname, "values": [], "sources": [pline]})

    for file_path in files_to_check:
        try:
            with open(file_path, 'r') as f:
                content = f.read()
                usages = extract_jsx_opening_tag(content, w["name"])
                for u in usages:
                    u["file"] = file_path
                    w_data["usages"].append(u)
        except Exception:
            continue
    inventory["wrappers"].append(w_data)

print(json.dumps(inventory))
