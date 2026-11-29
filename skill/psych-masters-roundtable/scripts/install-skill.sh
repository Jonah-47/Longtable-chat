#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SKILL_SRC="$(cd "${SCRIPT_DIR}/.." && pwd -P)"
SKILL_NAME="psych-masters-roundtable"

GEMINI_SKILLS_DIR="${HOME}/.gemini/config/skills"
CODEX_SKILLS_DIR="${HOME}/.codex/skills"
DRY_RUN=0
SKIP_REGISTRY_SYNC=0

ACTIVE_STAGING=""
ACTIVE_BACKUP=""
ACTIVE_TARGET=""
SWAP_IN_PROGRESS=0

cleanup_on_exit() {
  if [[ "${SWAP_IN_PROGRESS}" -eq 1 && -n "${ACTIVE_BACKUP}" && -n "${ACTIVE_TARGET}" ]]; then
    if [[ -e "${ACTIVE_BACKUP}" && ! -e "${ACTIVE_TARGET}" ]]; then
      mv "${ACTIVE_BACKUP}" "${ACTIVE_TARGET}" || true
    fi
  fi
  if [[ -n "${ACTIVE_STAGING}" && -d "${ACTIVE_STAGING}" ]]; then
    rm -rf "${ACTIVE_STAGING}" || true
  fi
}

trap cleanup_on_exit EXIT INT TERM

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --gemini-dir)
      GEMINI_SKILLS_DIR="$2"
      shift 2
      ;;
    --codex-dir)
      CODEX_SKILLS_DIR="$2"
      shift 2
      ;;
    --skip-registry-sync)
      SKIP_REGISTRY_SYNC=1
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--dry-run] [--gemini-dir PATH] [--codex-dir PATH] [--skip-registry-sync]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "${SKILL_SRC}/SKILL.md" ]]; then
  echo "Error: SKILL.md not found at ${SKILL_SRC}" >&2
  exit 1
fi

if [[ ! -f "${SKILL_SRC}/references/masters-profiles.md" ]]; then
  echo "Error: references/masters-profiles.md not found at ${SKILL_SRC}" >&2
  exit 1
fi

install_one() {
  local parent_dir="$1"
  local label="$2"
  local target_dir="${parent_dir}/${SKILL_NAME}"
  local stamp
  stamp="$(date +%Y%m%d-%H%M%S)"

  # Detect same-directory self-install before modifying anything
  if [[ -d "${target_dir}" ]]; then
    local resolved_target
    resolved_target="$(cd "${target_dir}" && pwd -P)"
    if [[ "${resolved_target}" == "${SKILL_SRC}" ]]; then
      echo "[skip] ${label}: source and target are the same directory (${resolved_target})"
      return 0
    fi
  fi

  local backup_root
  backup_root="$(dirname "${parent_dir}")/.skill-backups"
  local backup_dir="${backup_root}/${SKILL_NAME}.bak.${stamp}"

  if [[ "${DRY_RUN}" -eq 1 ]]; then
    echo "[dry-run] ${label}: would stage copy from ${SKILL_SRC} inside ${parent_dir}"
    if [[ -e "${target_dir}" ]]; then
      echo "[dry-run] ${label}: would backup existing ${target_dir} -> ${backup_dir} after staging verifies"
    fi
    echo "[dry-run] ${label}: would atomically activate ${target_dir}"
    return 0
  fi

  mkdir -p "${parent_dir}"

  # Stage copy first so any failure leaves the existing installation untouched
  ACTIVE_STAGING="$(mktemp -d "${parent_dir}/.${SKILL_NAME}.staging.XXXXXX")"

  if ! (
    cp "${SKILL_SRC}/SKILL.md" "${ACTIVE_STAGING}/SKILL.md" &&
    cp -R "${SKILL_SRC}/references" "${ACTIVE_STAGING}/references" &&
    cp -R "${SKILL_SRC}/scripts" "${ACTIVE_STAGING}/scripts" &&
    chmod +x "${ACTIVE_STAGING}/scripts/install-skill.sh" &&
    test -f "${ACTIVE_STAGING}/SKILL.md" &&
    test -f "${ACTIVE_STAGING}/references/masters-profiles.md"
  ); then
    rm -rf "${ACTIVE_STAGING}"
    ACTIVE_STAGING=""
    echo "Error: failed while staging ${SKILL_NAME} for ${label}; existing install unchanged." >&2
    return 1
  fi

  ACTIVE_TARGET="${target_dir}"
  ACTIVE_BACKUP=""
  SWAP_IN_PROGRESS=1

  if [[ -e "${target_dir}" ]]; then
    mkdir -p "${backup_root}"
    mv "${target_dir}" "${backup_dir}"
    ACTIVE_BACKUP="${backup_dir}"
    echo "[backup] ${label}: existing skill moved to ${backup_dir}"
  fi

  if ! mv "${ACTIVE_STAGING}" "${target_dir}"; then
    if [[ -n "${ACTIVE_BACKUP}" && -e "${ACTIVE_BACKUP}" && ! -e "${target_dir}" ]]; then
      mv "${ACTIVE_BACKUP}" "${target_dir}"
    fi
    rm -rf "${ACTIVE_STAGING}"
    ACTIVE_STAGING=""
    ACTIVE_BACKUP=""
    ACTIVE_TARGET=""
    SWAP_IN_PROGRESS=0
    echo "Error: failed to activate staged ${SKILL_NAME} for ${label}; restored backup." >&2
    return 1
  fi

  SWAP_IN_PROGRESS=0
  ACTIVE_STAGING=""
  ACTIVE_BACKUP=""
  ACTIVE_TARGET=""
  echo "[installed] ${label}: ${target_dir}"
}

install_one "${GEMINI_SKILLS_DIR}" "Antigravity (~/.gemini/config/skills)"
install_one "${CODEX_SKILLS_DIR}" "Codex (~/.codex/skills)"

if [[ "${DRY_RUN}" -eq 0 && "${SKIP_REGISTRY_SYNC}" -eq 0 ]]; then
  REGISTRY_SCRIPT="${HOME}/.codex/skill-registry/scripts/skill_registry.py"
  if [[ -f "${REGISTRY_SCRIPT}" ]]; then
    python3 "${REGISTRY_SCRIPT}" sync >/dev/null
    echo "[synced] Codex skill registry updated."
  fi
fi
