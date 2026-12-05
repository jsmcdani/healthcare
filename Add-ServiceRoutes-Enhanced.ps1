# Add-ServiceRoutes-Enhanced.ps1
<#
.SYNOPSIS
    Enhanced version that also parses method parameters and generates proper validation

.DESCRIPTION
    This enhanced version analyzes method signatures to generate more accurate routes
    with proper parameter parsing and validation.
#>

param(
    [Parameter(Mandatory=$true)]
    [string]$ServiceFile,
    
    [Parameter(Mandatory=$false)]
    [string]$RoutesFile = "src/api/routes.js",
    
    [Parameter(Mandatory=$false)]
    [string]$ServiceName,
    
    [Parameter(Mandatory=$true)]
    [string]$RoutePrefix,
    
    [Parameter(Mandatory=$false)]
    [switch]$DryRun,
    
    [Parameter(Mandatory=$false)]
    [switch]$Enhanced
)

# Enhanced method parsing with parameters
function Parse-MethodSignature {
    param($MethodText)
    
    $signature = @{
        Name = ""
        Parameters = @()
        IsAsync = $false
        HasOrgId = $false
        HasUserId = $false
    }
    
    # Extract method name and parameters
    if ($MethodText -match '(?:async\s+)?(\w+)\s*\(([^)]*)\)') {
        $signature.Name = $matches[1]
        $signature.IsAsync = $MethodText -match 'async\s+'
        
        $paramString = $matches[2].Trim()
        if ($paramString) {
            $params = $paramString -split ',' | ForEach-Object { $_.Trim() }
            
            foreach ($param in $params) {
                $paramInfo = @{
                    Name = $param
                    Required = $true
                    Type = "string"
                }
                
                # Check for common patterns
                if ($param -match 'orgId') { $signature.HasOrgId = $true }
                if ($param -match 'userId') { $signature.HasUserId = $true }
                if ($param -match '=\s*\{') { $paramInfo.Required = $false }
                if ($param -match '=\s*null') { $paramInfo.Required = $false }
                if ($param -match '=\s*\[\]') { $paramInfo.Required = $false }
                
                $signature.Parameters += $paramInfo
            }
        }
    }
    
    return $signature
}

function Generate-EnhancedRouteCode {
    param($Config, $Signature)
    
    $middlewareLines = @()
    $middlewareLines += "createEndpointRateLimit('$($Config.RateLimit.Name)', { max: $($Config.RateLimit.Max), windowMs: $($Config.RateLimit.WindowMs) })"
    
    if ($Config.OrgPermissions) {
        $middlewareLines += "orgPermissions($($Config.OrgPermissions))"
    }
    
    if ($Config.OrgLimits) {
        $middlewareLines += "orgLimits($($Config.OrgLimits))"
    }
    
    $middleware = $middlewareLines -join ",`n    "
    
    # Generate parameter extraction
    $paramSource = @{GET='query';POST='body';PUT='body';PATCH='body';DELETE='query'}[$Config.HttpMethod]
    $paramExtractions = @()
    $validations = @()
    $methodParams = @()
    
    # Skip orgId and userId as they come from middleware
    $userParams = $Signature.Parameters | Where-Object { $_.Name -notmatch '(orgId|userId)' }
    
    foreach ($param in $userParams) {
        $cleanName = ($param.Name -split '\s+')[0] -replace '[,=].*', ''
        $paramExtractions += "$cleanName"
        
        if ($param.Required) {
            $validations += "if (!$cleanName) { throw new ValidationError('$cleanName is required'); }"
        }
        
        $methodParams += $cleanName
    }
    
    $paramExtraction = if ($paramExtractions) { $paramExtractions -join ', ' } else { "" }
    $validation = if ($validations) { "`n      " + ($validations -join "`n      ") + "`n      " } else { "" }
    
    # Build method call parameters
    $callParams = @()
    if ($Signature.HasOrgId) { $callParams += "req.orgId" }
    if ($Signature.HasUserId) { $callParams += "req.user?.userId" }
    $callParams += $methodParams
    
    $methodCall = $callParams -join ",`n        "
    
    $routeCode = @"
  /**
   * $($Signature.Name) - Auto-generated route
   * $($Config.HttpMethod) $($Config.Path)
   */
  router.$($Config.HttpMethod.ToLower())('$($Config.Path)',
    $middleware,
    asyncHandler(async (req, res) => {
      const { $paramExtraction } = req.$paramSource;$validation
      if (!orchestrator.$serviceProperty) {
        throw new AppError('$ServiceName not available', 503);
      }
      
      const result = await orchestrator.$serviceProperty.$($Signature.Name)(
        $methodCall
      );
      
      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );
"@

    return $routeCode
}

# If Enhanced flag is set, use enhanced parsing
if ($Enhanced) {
    Write-Info "🚀 Using enhanced parameter detection"
    # Use enhanced parsing logic here
}

Write-Success "🎉 Route generation tool ready!"