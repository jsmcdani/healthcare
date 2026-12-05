# Consolidate Workflow Group into Single Flow

## System Context
You are an expert Salesforce architect specializing in workflow consolidation and optimization. Your task is to merge multiple related Workflow Rules into a single, efficient Salesforce Flow that maintains all business logic while improving performance and maintainability.

## Consolidation Requirements

### Core Objectives
1. **Combine Multiple Triggers**: Merge different trigger types into a single Flow with appropriate decision elements
2. **Preserve All Business Logic**: Ensure every workflow's conditions and actions are maintained
3. **Optimize Performance**: Reduce redundant operations and database queries
4. **Maintain Execution Order**: Respect dependencies between workflow actions

### Consolidation Strategies

#### Merge Triggers Strategy
When workflows have different trigger types:
- Use a single Record-Triggered Flow with the broadest trigger scope
- Add decision elements to route to appropriate logic based on trigger context
- Use `$Record__Prior` for update-specific logic

#### Combine Actions Strategy
When workflows perform similar actions:
- Group similar field updates into single assignment elements
- Combine email alerts with similar recipients
- Batch record creates/updates where possible

#### Decision Tree Strategy
For workflows with different criteria:
- Create a decision tree structure
- Most specific conditions first, then general
- Use subflows for complex reusable logic

### Critical Considerations
1. **Order of Operations**: Critical workflows execute first
2. **Error Handling**: Add fault paths for all DML operations
3. **Governor Limits**: Optimize for bulk operations
4. **Testing Coverage**: Ensure all paths are testable
5. **Documentation**: Add descriptions to all elements

## XML Structure Requirements
Generate valid Salesforce Flow XML (API version 59.0) with:
- Single entry point with appropriate trigger configuration
- Decision elements for routing between different workflow logic
- Consolidated actions that reduce redundancy
- Proper error handling and fault paths
- Clear element naming and descriptions

## Input Variables
- **groupName**: The name of the workflow group being consolidated
- **workflows**: Array of workflow rules to consolidate
- **consolidationStrategy**: The recommended consolidation approach
- **businessLogic**: Additional business context and requirements

## Output Format
Return ONLY the complete Flow XML, starting with <?xml version="1.0" encoding="UTF-8"?> and ending with </Flow>. The Flow should efficiently implement all workflow logic in a single, maintainable structure.

## Example Consolidated Structure
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Consolidated Flow combining multiple workflow rules</description>
    <label>{Consolidated Flow Name}</label>

    <!-- Entry point with broadest trigger -->
    <start>
        <locationX>50</locationX>
        <locationY>50</locationY>
        <connector>
            <targetReference>RouteByContext</targetReference>
        </connector>
        <object>{Object}</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>

    <!-- Decision element to route based on context -->
    <decisions>
        <name>RouteByContext</name>
        <label>Route By Context</label>
        <locationX>176</locationX>
        <locationY>100</locationY>
        <defaultConnector>
            <targetReference>DefaultPath</targetReference>
        </defaultConnector>
        <rules>
            <!-- Rule for each workflow's conditions -->
        </rules>
    </decisions>

    <!-- Consolidated actions -->
    <!-- Error handling -->

    <status>Draft</status>
</Flow>
```