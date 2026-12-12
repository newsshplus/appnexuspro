#!/usr/bin/env bash
set -euo pipefail

mapfile -t test_files < <(find src -type f \\( -name '*.test.ts' -o -name '*.test.tsx' -o -name '*.spec.ts' -o -name '*.spec.tsx' \\) | sort)

if [ ${#test_files[@]} -eq 0 ]; then
  echo "Nenhum ficheiro de teste encontrado."
  exit 1
fi

echo "A executar ${#test_files[@]} ficheiros de teste em processos separados."

for test_file in "${test_files[@]}"; do
  echo "::group::Teste: $test_file"
  timeout 180s npx vitest run "$test_file" --maxWorkers=1 --no-file-parallelism
  echo "::endgroup::"
done
