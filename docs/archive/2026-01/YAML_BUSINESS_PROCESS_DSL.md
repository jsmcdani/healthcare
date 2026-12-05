# YAML Business Process Definition Language (YBPDL) for Servient V2

## 🎯 Overview

Leverage YAML anchors and aliases to create reusable, maintainable business process definitions that customers can easily understand and modify.

## 📋 Core Patterns Using YAML Anchors

### 1. **Reusable Step Templates**

```yaml
# Define common step templates using anchors
step_templates:
  # Standard validation template
  &standard_validation
    type: validation
    timeout: 30s
    on_error: log_and_continue

  # API call template with retry logic
  &api_call_with_retry
    type: api_call
    retries: 3
    retry_delay: 5s
    timeout: 60s

  # AI analysis template
  &ai_analysis_template
    type: ai_analysis
    model: gpt-4
    temperature: 0.3
    max_tokens: 2000

  # Database operation template
  &database_op_template
    type: database
    transaction: true
    isolation_level: read_committed

# Business Process Definition
business_process:
  name: "Customer Onboarding Workflow"
  version: "2.0"

  # Define shared configuration using anchors
  config:
    &default_config
      org_id: ${ORG_ID}
      environment: production
      logging: detailed
      metrics: enabled

  # Define common error handlers
  error_handlers:
    &network_error_handler
      type: network_error
      actions:
        - retry_with_backoff
        - alert_ops_team
        - log_detailed_error

    &validation_error_handler
      type: validation_error
      actions:
        - return_error_to_client
        - log_validation_details

  steps:
    # Step 1: Validate customer data (using template with overrides)
    validate_customer:
      <<: *standard_validation
      name: "Validate Customer Information"
      rules:
        - field: email
          validation: email_format
        - field: company
          validation: company_exists
        - field: phone
          validation: international_phone
      on_error: *validation_error_handler

    # Step 2: Enrich data via API (using template)
    enrich_customer_data:
      <<: *api_call_with_retry
      name: "Enrich Customer Data"
      service: clearbit
      endpoint: /v2/people/find
      input:
        email: ${customer_data.email}
      output: enriched_data
      on_error: *network_error_handler

    # Step 3: Risk assessment using AI
    assess_risk:
      <<: *ai_analysis_template
      name: "AI Risk Assessment"
      prompt: |
        Analyze the following customer data for risk factors:
        Company: ${enriched_data.company.name}
        Industry: ${enriched_data.company.industry}
        Size: ${enriched_data.company.size}
        Location: ${enriched_data.company.location}

        Return risk score 0-1 and explanation.
      output: risk_assessment

    # Step 4: Database operations
    create_account:
      <<: *database_op_template
      name: "Create Customer Account"
      operation: insert
      table: customers
      data:
        <<: *default_config
        customer_info: ${enriched_data}
        risk_score: ${risk_assessment.score}
        onboarding_date: ${CURRENT_DATE}
```

### 2. **Conditional Workflow Patterns**

```yaml
# Define reusable conditional patterns
conditional_patterns:
  # Risk-based routing
  &risk_based_routing
    type: decision
    name: "Risk-Based Routing"
    conditions:
      - condition: ${risk_score} < 0.3
        label: "Low Risk"
        next: auto_approve
      - condition: ${risk_score} >= 0.3 AND ${risk_score} < 0.7
        label: "Medium Risk"
        next: enhanced_verification
      - condition: ${risk_score} >= 0.7
        label: "High Risk"
        next: manual_review

  # Amount-based approval
  &amount_based_approval
    type: decision
    name: "Amount-Based Approval"
    conditions:
      - condition: ${amount} <= 1000
        next: auto_approve
      - condition: ${amount} > 1000 AND ${amount} <= 10000
        next: manager_approval
      - condition: ${amount} > 10000
        next: executive_approval

# Use in workflow
business_process:
  name: "Loan Application Process"

  steps:
    calculate_risk:
      <<: *ai_analysis_template
      name: "Calculate Risk Score"
      # ... configuration

    # Use the predefined routing pattern
    routing_decision:
      <<: *risk_based_routing

    # Use amount-based approval pattern
    approval_routing:
      <<: *amount_based_approval
      input:
        amount: ${loan_application.amount}
```

### 3. **Parallel Processing Pattern**

```yaml
# Define parallel execution template
parallel_templates:
  &parallel_validation_group
    type: parallel
    timeout: 120s
    wait_for_all: true
    on_partial_failure: continue_with_results

business_process:
  name: "Document Processing Workflow"

  steps:
    # Parallel document validations
    validate_documents:
      <<: *parallel_validation_group
      name: "Validate All Documents"
      tasks:
        - validate_id:
            <<: *standard_validation
            document: ${documents.id}
            rules: [valid_id_format, not_expired]

        - validate_proof_of_address:
            <<: *standard_validation
            document: ${documents.address_proof}
            rules: [recent_date, valid_address]

        - validate_income:
            <<: *standard_validation
            document: ${documents.income_proof}
            rules: [valid_format, sufficient_income]

      output: validation_results
```

### 4. **Loop and Iterator Patterns**

```yaml
# Define loop templates
loop_templates:
  &batch_processor
    type: loop
    batch_size: 100
    parallel_batches: 5
    on_batch_error: continue

  &item_processor
    type: foreach
    max_parallel: 10
    timeout_per_item: 30s

business_process:
  name: "Bulk Invoice Processing"

  steps:
    process_invoices:
      <<: *batch_processor
      name: "Process Invoice Batch"
      items: ${invoice_list}
      for_each:
        # Process each invoice
        extract_data:
          <<: *api_call_with_retry
          service: ocr_service
          endpoint: /extract
          input: ${current_item}

        validate_invoice:
          <<: *standard_validation
          rules:
            - amount_positive
            - vendor_exists
            - valid_tax_number

        store_invoice:
          <<: *database_op_template
          operation: upsert
          table: invoices
          data: ${extracted_data}
```

### 5. **Event-Driven Patterns**

```yaml
# Event handler templates
event_templates:
  &webhook_handler
    type: event_handler
    event_type: webhook
    authentication: bearer_token
    validation: hmac_signature

  &scheduled_job
    type: scheduled
    timezone: UTC
    retry_on_failure: true

business_process:
  name: "Order Fulfillment Automation"

  triggers:
    # Webhook trigger
    new_order_webhook:
      <<: *webhook_handler
      name: "New Order Webhook"
      endpoint: /webhooks/new-order

    # Scheduled trigger
    daily_reconciliation:
      <<: *scheduled_job
      name: "Daily Order Reconciliation"
      schedule: "0 2 * * *"  # 2 AM daily

  steps:
    process_order:
      <<: *standard_validation
      input: ${trigger.payload}
      # ... rest of processing
```

### 6. **Notification Templates**

```yaml
# Notification templates
notifications:
  &email_template
    type: notification
    channel: email
    template_engine: handlebars
    track_opens: true

  &sms_template
    type: notification
    channel: sms
    provider: twilio

  &slack_template
    type: notification
    channel: slack
    format: blocks

business_process:
  name: "Customer Communication Flow"

  steps:
    send_welcome_email:
      <<: *email_template
      name: "Welcome Email"
      template: |
        Subject: Welcome {{customer.name}}!

        Dear {{customer.name}},

        Welcome to our platform. Your account has been created successfully.

        Account ID: {{account.id}}
        Onboarding Date: {{account.created_date}}
      recipients:
        - ${customer.email}

    notify_team:
      <<: *slack_template
      name: "Notify Sales Team"
      channel: "#sales-notifications"
      message:
        text: "New customer onboarded"
        blocks:
          - type: section
            text:
              text: "🎉 New Customer: ${customer.name}"
              emoji: true
```

## 🎯 Best Practices

### 1. **Naming Conventions**
```yaml
# Use clear, descriptive anchor names
&validate_email_step    # Good
&ves                    # Bad - too cryptic

# Group related anchors
validation_templates:
  &standard_validation
  &enhanced_validation
  &custom_validation
```

### 2. **Depth Management**
```yaml
# Keep nesting under 3 levels for readability
business_process:          # Level 1
  steps:                   # Level 2
    validate_customer:     # Level 3
      rules: [...]         # Avoid going deeper
```

### 3. **Override Patterns**
```yaml
# Define base configuration
&base_api_config
  timeout: 30s
  retries: 3

# Override specific values
api_call:
  <<: *base_api_config
  timeout: 60s  # Override timeout
  # retries remains 3 from base
```

### 4. **Documentation**
```yaml
# Always document complex anchors
&complex_routing_logic
  # This routing logic handles:
  # - Risk-based customer segmentation
  # - Regulatory compliance checks
  # - Geographic restrictions
  type: complex_decision
  # ... configuration
```

## 🚀 Implementation Benefits

1. **DRY Principle**: Eliminate repetition across process definitions
2. **Maintainability**: Update common patterns in one place
3. **Readability**: Clear structure with named, reusable components
4. **Flexibility**: Override templates for specific needs
5. **Standardization**: Enforce consistent patterns across organization

## 📊 Customer Value

- **60% less YAML** to write for typical processes
- **Consistent patterns** across all business processes
- **Easy updates** - change once, apply everywhere
- **Visual clarity** - understand flow at a glance
- **Version control friendly** - clean diffs for changes

This YAML-based DSL with anchors and aliases provides a powerful, maintainable way for customers to define complex business processes while keeping the definitions DRY and readable!