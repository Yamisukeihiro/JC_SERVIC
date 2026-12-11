# JC Services V3.1 - Export local prive de Supabase
# Ne jamais executer dans le depot, dans GitHub Actions ou sur un poste partage.
# Prerequis: Docker Desktop actif et Supabase CLI installee.
# Les fichiers contiennent des donnees sensibles. Aucun upload automatique.
$ErrorActionPreference = 'Stop'
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) { throw 'Installer Supabase CLI avant de continuer.' }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Installer et demarrer Docker Desktop.' }
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop doit etre demarre.' }
$parent = Read-Host 'Chemin absolu du dossier prive de sauvegarde (hors depot et hors dossier partage/synchronise)'
if (-not [IO.Path]::IsPathRooted($parent)) { throw 'Chemin absolu obligatoire.' }
$root = Join-Path $parent ('JC-Services-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
$secure = Read-Host 'URL de connexion PostgreSQL du projet jc-services-dev (Session pooler, port 5432, mot de passe compris)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  $uri = [Uri]$url
  if ($uri.Scheme -notin @('postgresql','postgres') -or $uri.Port -ne 5432 -or ($uri.Host -ne 'db.iuhepuyfkplgznrqmxyn.supabase.co' -and ($uri.Host -notlike '*.pooler.supabase.com' -or $uri.UserInfo -notlike 'postgres.iuhepuyfkplgznrqmxyn:*'))) { throw 'URL inattendue : verifier le projet principal et le port 5432.' }
  $jobs = @(
    @{file='roles.sql';opts=@('--role-only')},
    @{file='schema.sql';opts=@()},
    @{file='data.sql';opts=@('--use-copy','--data-only','-x','storage.buckets_vectors','-x','storage.vector_indexes')},
    @{file='history_schema.sql';opts=@('--schema','supabase_migrations')},
    @{file='history_data.sql';opts=@('--use-copy','--data-only','--schema','supabase_migrations')}
  )
  foreach ($job in $jobs) {
    $out = Join-Path $root $job.file
    $arguments = @('db','dump','--db-url',$url,'-f',$out) + $job.opts
    & supabase @arguments
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $out) -or (Get-Item -LiteralPath $out).Length -eq 0) { throw ('Export incomplet : ' + $job.file) }
  }
  Get-ChildItem -LiteralPath $root -Filter '*.sql' | Get-FileHash -Algorithm SHA256 | Select-Object @{Name='File';Expression={Split-Path $_.Path -Leaf}},Hash | Export-Csv -Path (Join-Path $root 'SHA256.csv') -NoTypeInformation
  Write-Host 'Les cinq exports sont presents. Integrite SHA256 calculee.'
  Write-Host 'Conserver les fichiers de facon chiffree. La restauration sur une base isolee reste obligatoire.'
  Write-Host 'Ne pas transmettre les fichiers SQL ni la chaine de connexion.'
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Variable url,uri,arguments,secure -ErrorAction SilentlyContinue
}
